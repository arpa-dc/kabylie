'use strict';

const { PermissionFlagsBits } = require('discord.js');
const env = require('../../config/env');
const repo = require('../../database/repositories/antilinks');
const logs = require('../logs');
const { findViolation } = require('./detect');
const { embed } = require('../../utils/embeds');
const { withLock } = require('../../utils/locks');
const { memberHasRole } = require('../../utils/permissions');
const logger = require('../../utils/logger');

const TIMEOUT_MS = 60_000;
const CONFIG_TTL_MS = 30_000;

let cached = null;
const processed = new Set();
const warnedChannels = new Set();

async function getConfig(guildId) {
  if (cached && Date.now() - cached.at < CONFIG_TTL_MS) return cached.value;
  const value = await repo.get(guildId);
  cached = { at: Date.now(), value };
  return value;
}

function invalidateConfig() {
  cached = null;
}

function isExempt(message, member, config) {
  const channelIds = [message.channelId, message.channel?.parentId, message.channel?.parent?.parentId].filter(Boolean);
  if (channelIds.some((id) => config.whitelist_channels.includes(id))) return true;
  if (config.whitelist_roles.some((roleId) => memberHasRole(member, roleId))) return true;
  // Les administrateurs et le propriétaire ne peuvent de toute façon pas être exclus : ils sont ignorés.
  return member.id === message.guild.ownerId || member.permissions.has(PermissionFlagsBits.Administrator);
}

async function handleMessage(client, message) {
  if (!message.guild || message.guild.id !== env.GUILD_ID) return;
  if (message.partial) message = await message.fetch().catch(() => null);
  if (!message || message.author?.bot || message.webhookId || message.system) return;
  if (!message.content) return;

  const config = await getConfig(message.guild.id);
  if (!config.enabled) return;

  const host = findViolation(message.content, config.whitelist_domains);
  if (!host) return;

  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member || isExempt(message, member, config)) return;

  // Un même message n'est jamais sanctionné deux fois (création puis modification, événements rapprochés).
  if (processed.has(message.id)) return;
  processed.add(message.id);
  setTimeout(() => processed.delete(message.id), 5 * 60 * 1000).unref();

  await withLock(`antilinks:${member.id}`, async () => {
    try {
      await message.delete();
    } catch (error) {
      if (error.code === 10008) return; // déjà supprimé
      if (!warnedChannels.has(message.channelId)) {
        warnedChannels.add(message.channelId);
        logger.warn(`Anti-liens : suppression impossible dans ${message.channelId} (${error.message}). Permission « Gérer les messages » requise.`);
      }
      return;
    }

    let timedOut = false;
    if (member.moderatable) {
      timedOut = await member.timeout(TIMEOUT_MS, 'Anti-liens : lien non autorisé').then(() => true).catch(() => false);
    }

    await member
      .send({
        embeds: [
          embed({
            title: 'Message supprimé',
            description: `Les liens ne sont pas autorisés dans <#${message.channelId}>.${timedOut ? '\nVous avez été exclu temporairement pendant 1 minute.' : ''}`,
          }),
        ],
      })
      .catch(() => {}); // messages privés fermés

    await logs.log(message.guild, {
      action: 'antilinks',
      authorId: client.user.id,
      targetId: member.id,
      reason: 'Lien non autorisé',
      details: `Salon : <#${message.channelId}> · domaine : ${host} · exclusion : ${timedOut ? '1 minute' : 'non appliquée'}`,
      metadata: { host, channelId: message.channelId, timedOut },
    });
  });
}

module.exports = { name: 'antiLinks', handleMessage, invalidateConfig };
