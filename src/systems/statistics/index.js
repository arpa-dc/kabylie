'use strict';

const env = require('../../config/env');
const { CHANNELS, STATS_INTERVAL_MS } = require('../../config/constants');
const { embed } = require('../../utils/embeds');
const { upsertPanel } = require('../../utils/panels');
const logger = require('../../utils/logger');

const PANEL_KEY = 'stats_panel';
const TITLE = '/kabylie Statistiques';

async function collect(client) {
  // Le décompte des membres en ligne vient de l'API (withCounts) : aucun intent privilégié de présence requis.
  const fetched = await client.guilds.fetch({ guild: env.GUILD_ID, withCounts: true, force: true });
  const guild = client.guilds.cache.get(env.GUILD_ID) ?? fetched;
  const voiceStates = guild.voiceStates.cache.filter((state) => state.channelId);

  return {
    guild,
    total: guild.memberCount,
    online: fetched.approximatePresenceCount ?? null,
    inVoice: voiceStates.size,
    streaming: voiceStates.filter((state) => state.streaming).size,
    boosts: guild.premiumSubscriptionCount ?? 0,
  };
}

/**
 * Reproduit le panneau de référence : titre en gras, cinq lignes « libellé en italique : valeur en gras »,
 * miniature à droite. Sans footer ni horodatage, comme sur la capture.
 */
function buildPayload(stats) {
  const value = (n) => (n === null || n === undefined ? '—' : String(n));
  const line = (label, n) => `*${label} :* **${value(n)}**`;

  const lines = [
    line('Membres', stats.total),
    line('En ligne', stats.online),
    line('En vocal', stats.inVoice),
    line('En stream', stats.streaming),
    line('Boosts', stats.boosts),
  ];

  return {
    embeds: [
      embed({
        title: TITLE,
        description: lines.join('\n'),
        thumbnail: stats.guild.iconURL({ size: 256 }) ?? undefined,
        footer: false,
      }),
    ],
    allowedMentions: { parse: [] },
  };
}

/** Actualise le panneau : envoie un nouveau message puis supprime l'ancien. */
async function update(client) {
  const stats = await collect(client);
  const message = await upsertPanel(client, {
    key: PANEL_KEY,
    channelId: CHANNELS.STATS,
    payload: buildPayload(stats),
    matches: (m) => m.embeds[0]?.title === TITLE,
    replace: true, // un nouveau message à chaque actualisation ; l'ancien est supprimé
  });
  logger.info(message ? 'Panneau de statistiques renvoyé' : 'Panneau de statistiques : mise à jour déjà en cours ailleurs');
  return message;
}

module.exports = {
  name: 'statistics',
  update,
  buildPayload,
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
