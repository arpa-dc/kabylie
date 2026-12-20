'use strict';

const { ChannelType } = require('discord.js');
const env = require('../../config/env');
const { CHANNELS, STATS_INTERVAL_MS } = require('../../config/constants');
const { embed } = require('../../utils/embeds');
const { ts } = require('../../utils/discord');
const { upsertPanel } = require('../../utils/panels');
const logger = require('../../utils/logger');

const PANEL_KEY = 'stats_panel';
const TITLE = '/kabylie Statistiques';

async function collect(client) {
  // Le décompte des membres en ligne vient de l'API (withCounts) : aucun intent privilégié de présence requis.
  const fetched = await client.guilds.fetch({ guild: env.GUILD_ID, withCounts: true, force: true });
  const guild = client.guilds.cache.get(env.GUILD_ID) ?? fetched;

  let members = guild.members.cache;
  try {
    members = await guild.members.fetch();
  } catch (error) {
    logger.warn(`Statistiques : liste des membres incomplète (${error.message}), utilisation du cache`);
  }

  const bots = members.filter((member) => member.user.bot).size;
  const voiceStates = guild.voiceStates.cache.filter((state) => state.channelId);

  return {
    guild,
    total: guild.memberCount,
    humans: Math.max(0, guild.memberCount - bots),
    bots,
    online: fetched.approximatePresenceCount ?? null,
    inVoice: voiceStates.size,
    streaming: voiceStates.filter((state) => state.streaming).size,
    boosts: guild.premiumSubscriptionCount ?? 0,
    boostTier: guild.premiumTier ?? 0,
    channels: guild.channels.cache.filter((channel) => channel.type !== ChannelType.GuildCategory).size,
    roles: Math.max(0, guild.roles.cache.size - 1),
    emojis: guild.emojis.cache.size,
  };
}

function buildPayload(stats) {
  const format = (n) => (n === null ? '—' : n.toLocaleString('fr-FR'));
  const line = (label, value) => `*${label} :* **${value}**`;

  const lines = [
    line('Membres', format(stats.total)),
    line('Humains', format(stats.humans)),
    line('Bots', format(stats.bots)),
    line('En ligne', format(stats.online)),
    line('En vocal', format(stats.inVoice)),
    line('En stream', format(stats.streaming)),
    line('Boosts', format(stats.boosts)),
    line('Niveau de boost', stats.boostTier),
    line('Salons', format(stats.channels)),
    line('Rôles', format(stats.roles)),
    line('Émojis', format(stats.emojis)),
    line('Serveur créé', ts(stats.guild.createdAt, 'D')),
  ];

  return {
    embeds: [
      embed({
        title: TITLE,
        description: lines.join('\n'),
        thumbnail: stats.guild.iconURL({ size: 256 }) ?? undefined,
        timestamp: true,
      }),
    ],
    allowedMentions: { parse: [] },
  };
}

/** Met à jour le panneau (modifie le message existant, en recrée un seulement s'il a disparu). */
async function update(client) {
  const stats = await collect(client);
  const message = await upsertPanel(client, {
    key: PANEL_KEY,
    channelId: CHANNELS.STATS,
    payload: buildPayload(stats),
    matches: (m) => m.embeds[0]?.title === TITLE,
  });
  logger.info(message ? 'Panneau de statistiques mis à jour' : 'Panneau de statistiques : mise à jour déjà en cours ailleurs');
  return message;
}

module.exports = {
  name: 'statistics',
  update,
  tasks: [
    {
      name: 'stats-panel',
      intervalMs: STATS_INTERVAL_MS,
      persistent: true, // l'échéance de 48 h est conservée en base : elle survit aux redémarrages
      checkEveryMs: 10 * 60 * 1000,
      run: update,
    },
  ],
};
