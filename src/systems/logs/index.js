'use strict';

const actionLogs = require('../../database/repositories/actionLogs');
const settings = require('../../database/repositories/settings');
const { embed } = require('../../utils/embeds');
const logger = require('../../utils/logger');
const { truncate } = require('../../utils/discord');

const CATEGORIES = {
  moderation: 'Modération',
  tickets: 'Tickets',
  roles: 'Rôles personnalisés',
  voice: 'Salons vocaux',
  antilinks: 'Anti-liens',
  giveaways: 'Giveaways',
};

const ACTIONS = {
  timeout: ['Timeout', 'moderation'],
  untimeout: ['Fin de timeout', 'moderation'],
  kick: ['Expulsion', 'moderation'],
  bl: ['Ajout à la blacklist', 'moderation'],
  unbl: ['Retrait de la blacklist', 'moderation'],
  lock: ['Salon verrouillé', 'moderation'],
  unlock: ['Salon déverrouillé', 'moderation'],
  antilinks: ['Lien supprimé', 'antilinks'],
  antilinks_config: ['Configuration anti-liens', 'antilinks'],
  ticket_create: ['Ticket créé', 'tickets'],
  ticket_close: ['Ticket fermé', 'tickets'],
  ticket_reopen: ['Ticket réouvert', 'tickets'],
  ticket_delete: ['Ticket supprimé', 'tickets'],
  ticket_claim: ['Ticket réclamé', 'tickets'],
  ticket_unclaim: ['Ticket libéré', 'tickets'],
  ticket_add: ['Membre ajouté au ticket', 'tickets'],
  ticket_remove: ['Membre retiré du ticket', 'tickets'],
  ticket_transcript: ['Transcription générée', 'tickets'],
  ticket_config: ['Configuration des tickets', 'tickets'],
  booster_role_create: ['Rôle personnalisé créé', 'roles'],
  booster_role_delete: ['Rôle personnalisé supprimé', 'roles'],
  booster_config: ['Configuration des rôles boosters', 'roles'],
  voice_create: ['Salon vocal créé', 'voice'],
  voice_delete: ['Salon vocal supprimé', 'voice'],
  voice_action: ['Action sur un salon vocal', 'voice'],
  voice_config: ['Configuration des salons vocaux', 'voice'],
  giveaway_create: ['Giveaway créé', 'giveaways'],
  giveaway_end: ['Giveaway terminé', 'giveaways'],
  giveaway_reroll: ['Giveaway relancé', 'giveaways'],
  giveaway_cancel: ['Giveaway annulé', 'giveaways'],
};

async function resolveChannelId(guildId, category) {
  const map = (await settings.get(guildId, 'log_channels', {})) ?? {};
  return map[category] ?? map.default ?? null;
}

/**
 * Enregistre une action en base puis la publie dans le salon de logs configuré.
 * Ne lève jamais d'erreur : un échec de journalisation ne doit pas bloquer l'action elle-même.
 *   details : texte libre ; fields : champs supplémentaires [{ name, value }]
 */
async function log(guild, { action, authorId, targetId, reason, details, fields, metadata }) {
  const [label, category] = ACTIONS[action] ?? [action, 'moderation'];

  try {
    await actionLogs.insert({ guildId: guild.id, action, authorId, targetId, reason, metadata: metadata ?? {} });
  } catch (error) {
    logger.error(`Journal : écriture en base impossible (${action})`, error);
  }

  try {
    const channelId = await resolveChannelId(guild.id, category);
    if (!channelId) return;
    const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel?.isTextBased()) return;

    const entries = [
      { name: 'Auteur', value: authorId ? `<@${authorId}> (${authorId})` : 'Système', inline: true },
      { name: 'Personne concernée', value: targetId ? `<@${targetId}> (${targetId})` : '—', inline: true },
      { name: 'Raison', value: truncate(reason || '—', 1000) },
    ];
    if (details) entries.push({ name: 'Détails', value: truncate(details, 1000) });
    for (const field of fields ?? []) entries.push(field);

    await channel.send({
      embeds: [embed({ title: label, fields: entries, timestamp: true })],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    logger.warn(`Journal : publication impossible (${action}) : ${error.message}`);
  }
}

module.exports = { name: 'logs', log, CATEGORIES, ACTIONS };
