'use strict';

const { PermissionFlagsBits } = require('discord.js');
const db = require('../database/connection');
const persistentMessages = require('../database/repositories/persistentMessages');

async function fetchMessage(channel, messageId) {
  try {
    return await channel.messages.fetch(messageId);
  } catch (error) {
    if (error.code === 10008) return null; // message supprimé
    throw error;
  }
}

/**
 * Publie ou met à jour un message permanent sans jamais créer de doublon :
 *  1. message enregistré en base -> modifié ;
 *  2. sinon, message du bot reconnu dans les 50 derniers messages -> adopté ;
 *  3. sinon -> nouveau message, enregistré immédiatement.
 * Avec replace: true, un NOUVEAU message est envoyé à chaque appel puis les anciens panneaux du bot sont supprimés
 * (un seul panneau reste visible).
 * Le tout sous verrou PostgreSQL pour éviter une double publication entre instances.
 * Retourne le message, ou null si une autre instance est déjà en train de le faire.
 */
async function upsertPanel(client, { key, channelId, payload, matches, replace = false }) {
  const channel = await client.channels.fetch(channelId);
  if (!channel?.isTextBased() || !channel.guild) throw new Error(`Salon ${channelId} introuvable ou non textuel`);

  const needed = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ReadMessageHistory,
  ];
  if (!channel.permissionsFor(channel.guild.members.me)?.has(needed)) {
    throw new Error(`Permissions insuffisantes dans le salon ${channelId} (voir, écrire, intégrer des liens, historique)`);
  }

  const guildId = channel.guild.id;
  const result = await db.withAdvisoryLock(`panel:${key}`, async () => {
    const stored = await persistentMessages.get(guildId, key);

    let message = null;
    if (stored && stored.channelId === channel.id) message = await fetchMessage(channel, stored.messageId);

    if (replace) {
      // Anciens panneaux : celui enregistré en base + tout panneau du bot encore visible dans les derniers messages.
      const olds = message ? [message] : [];
      const recent = await channel.messages.fetch({ limit: 50 });
      for (const m of recent.values()) {
        if (m.author.id === client.user.id && matches(m) && !olds.some((old) => old.id === m.id)) olds.push(m);
      }

      const fresh = await channel.send(payload);
      await persistentMessages.set(guildId, key, channel.id, fresh.id);
      for (const old of olds) await old.delete().catch(() => {});
      return fresh;
    }

    if (!message) {
      const recent = await channel.messages.fetch({ limit: 50 });
      message = recent.find((m) => m.author.id === client.user.id && matches(m)) ?? null;
    }

    if (message) await message.edit(payload);
    else message = await channel.send(payload);

    await persistentMessages.set(guildId, key, channel.id, message.id);
    return message;
  });

  return result.acquired ? result.value : null;
}

module.exports = { upsertPanel, fetchMessage };
