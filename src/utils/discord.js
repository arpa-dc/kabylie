'use strict';

const { ChannelType, PermissionsBitField, OverwriteType } = require('discord.js');

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

/** Récupère un membre, ou null s'il a quitté le serveur. */
async function fetchMember(guild, userId) {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if (error.code === 10007 || error.code === 10013) return null;
    throw error;
  }
}

/** Balise de date Discord : <t:...:style>. */
function ts(date, style = 'f') {
  return `<t:${Math.floor(new Date(date).getTime() / 1000)}:${style}>`;
}

function truncate(text, max) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Accepte #RRGGBB ou RRGGBB. Retourne un entier, ou null si invalide. */
function parseHexColor(input) {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(String(input ?? '').trim());
  return match ? parseInt(match[1], 16) : null;
}

const MODIFIER = '[\\uFE0F\\u{1F3FB}-\\u{1F3FF}]?';
const UNICODE_EMOJI = new RegExp(
  `^(?:\\p{Extended_Pictographic}${MODIFIER}(?:\\u200D\\p{Extended_Pictographic}${MODIFIER})*|\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F?\\u20E3)$`,
  'u',
);
const CUSTOM_EMOJI = /^<a?:\w{2,32}:\d{17,20}>$/;

/** Emoji Unicode ou emoji personnalisé de serveur (<:nom:id>). */
function isValidEmoji(value) {
  const text = String(value ?? '').trim();
  return UNICODE_EMOJI.test(text) || CUSTOM_EMOJI.test(text);
}

function isHttpUrl(value) {
  return /^https?:\/\/\S{3,2000}$/i.test(String(value ?? '').trim());
}

/**
 * Fusionne des permission overwrites : celles du parent sont conservées,
 * les nôtres s'y ajoutent (allow/deny) sans effacer le reste.
 */
function mergeOverwrites(parent, ours) {
  const map = new Map();
  if (parent?.permissionOverwrites) {
    for (const overwrite of parent.permissionOverwrites.cache.values()) {
      map.set(overwrite.id, {
        id: overwrite.id,
        type: overwrite.type,
        allow: overwrite.allow.bitfield,
        deny: overwrite.deny.bitfield,
      });
    }
  }
  for (const entry of ours) {
    const allow = PermissionsBitField.resolve(entry.allow ?? []);
    const deny = PermissionsBitField.resolve(entry.deny ?? []);
    const previous = map.get(entry.id) ?? { id: entry.id, type: entry.type, allow: 0n, deny: 0n };
    map.set(entry.id, {
      id: entry.id,
      type: entry.type ?? previous.type ?? OverwriteType.Role,
      allow: (previous.allow & ~deny) | allow,
      deny: (previous.deny & ~allow) | deny,
    });
  }
  return [...map.values()];
}

module.exports = { TEXT_CHANNEL_TYPES, fetchMember, ts, truncate, parseHexColor, isHttpUrl, isValidEmoji, mergeOverwrites };
