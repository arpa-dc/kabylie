'use strict';

const { ChannelType, OverwriteType } = require('discord.js');
const env = require('../../config/env');
const { CHANNELS } = require('../../config/constants');
const tempVoice = require('../../database/repositories/tempVoice');
const blacklist = require('../../database/repositories/blacklist');
const settings = require('../../database/repositories/settings');
const logs = require('../logs');
const panel = require('./panel');
const { withLock } = require('../../utils/locks');
const { mergeOverwrites } = require('../../utils/discord');
const logger = require('../../utils/logger');

const BOT_PERMISSIONS = ['ViewChannel', 'Connect', 'ManageChannels', 'ManageRoles', 'MoveMembers', 'SendMessages', 'EmbedLinks'];

async function getStaffRoles(guildId) {
  return (await settings.get(guildId, 'voice_staff_roles', [])) ?? [];
}

async function deleteChannel(guild, channelId, reason) {
  await withLock(`voice:chan:${channelId}`, async () => {
    const channel = guild.channels.cache.get(channelId);
    if (channel) {
      try {
        await channel.delete(reason);
      } catch (error) {
        if (error.code !== 10003) throw error; // 10003 : salon déjà supprimé
      }
    }
    const row = await tempVoice.get(channelId);
    if (!row) return;
    await tempVoice.remove(channelId);
    await logs.log(guild, {
      action: 'voice_delete',
      targetId: row.owner_id,
      details: `Salon : ${channel?.name ?? channelId}`,
      reason,
    });
  });
}

async function createFor(state) {
  const { guild } = state;
  const member = state.member;

  await withLock(`voice:create:${member.id}`, async () => {
    if (member.voice.channelId !== CHANNELS.VOICE_CREATE) return; // parti entre-temps

    if (await blacklist.isBlacklisted(guild.id, member.id)) {
      await member.voice.disconnect('Membre blacklisté').catch(() => {});
      return;
    }

    // Un seul salon par propriétaire : si le membre en a déjà un, on l'y ramène.
    for (const existing of await tempVoice.findByOwner(guild.id, member.id)) {
      const channel = guild.channels.cache.get(existing.channel_id);
      if (channel) {
        await member.voice.setChannel(channel).catch(() => {});
        return;
      }
      await tempVoice.remove(existing.channel_id);
    }

    const me = guild.members.me;
    const creation = state.channel;
    const needed = creation.permissionsFor(me);
    if (!needed?.has(['ManageChannels', 'MoveMembers', 'ManageRoles'])) {
      logger.error('Vocaux temporaires : permissions manquantes (Gérer les salons, Déplacer des membres, Gérer les rôles)');
      return;
    }

    const staffRoles = (await getStaffRoles(guild.id)).filter((id) => guild.roles.cache.has(id));
    const overwrites = mergeOverwrites(creation.parent, [
      { id: member.id, type: OverwriteType.Member, allow: ['ViewChannel', 'Connect'] },
      { id: me.id, type: OverwriteType.Member, allow: BOT_PERMISSIONS },
      ...staffRoles.map((id) => ({ id, type: OverwriteType.Role, allow: ['ViewChannel', 'Connect'] })),
    ]);

    const channel = await guild.channels.create({
      name: `Voc de ${member.displayName}`.slice(0, 100),
      type: ChannelType.GuildVoice,
      parent: creation.parentId ?? undefined,
      permissionOverwrites: overwrites,
      reason: `Salon vocal temporaire de ${member.user.tag}`,
    });
    await tempVoice.insert({ channelId: channel.id, guildId: guild.id, ownerId: member.id });

    try {
      await member.voice.setChannel(channel, 'Salon vocal temporaire');
    } catch (error) {
      // Le membre s'est déconnecté pendant la création : on nettoie.
      await channel.delete('Création annulée').catch(() => {});
      await tempVoice.remove(channel.id);
      logger.warn(`Vocaux temporaires : déplacement impossible (${error.message})`);
      return;
    }

    try {
      const message = await channel.send(panel.payload(member.id));
      await tempVoice.setPanelMessage(channel.id, message.id);
    } catch (error) {
      logger.warn(`Vocaux temporaires : panneau impossible à publier (${error.message})`);
    }

    await logs.log(guild, {
      action: 'voice_create',
      authorId: member.id,
      targetId: member.id,
      details: `Salon : <#${channel.id}>`,
    });
  });
}

async function deleteIfEmpty(guild, channelId) {
  const row = await tempVoice.get(channelId);
  if (!row) return;
  const channel = guild.channels.cache.get(channelId);
  if (channel && channel.members.size > 0) return;
  await deleteChannel(guild, channelId, 'Salon vocal temporaire vide');
}

async function handleVoiceStateUpdate(client, oldState, newState) {
  if (oldState.guild.id !== env.GUILD_ID) return;
  if (oldState.channelId === newState.channelId) return;

  const member = newState.member ?? oldState.member;
  if (newState.channelId === CHANNELS.VOICE_CREATE && member && !member.user.bot) {
    await createFor(newState);
  }
  if (oldState.channelId) await deleteIfEmpty(oldState.guild, oldState.channelId);
}

/** Au démarrage : supprime les salons disparus ou vides, conserve les autres (panneaux toujours fonctionnels). */
async function reconcile(client) {
  const guild = client.guilds.cache.get(env.GUILD_ID);
  if (!guild) return;

  for (const row of await tempVoice.list(guild.id)) {
    try {
      const channel = guild.channels.cache.get(row.channel_id);
      if (!channel) await tempVoice.remove(row.channel_id);
      else if (channel.members.size === 0) await deleteChannel(guild, row.channel_id, 'Salon vocal temporaire vide');
    } catch (error) {
      logger.error(`Vocaux temporaires : nettoyage de ${row.channel_id} impossible`, error);
    }
  }
}

module.exports = { handleVoiceStateUpdate, reconcile, getStaffRoles };
