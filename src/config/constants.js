'use strict';

// Identifiants fournis pour le serveur /kabylie.
module.exports = Object.freeze({
  COLOR: 0xffffff,
  FOOTER: '/kabylie',

  CHANNELS: Object.freeze({
    STATS: '1583849467839385721',
    BOOSTER_PANEL: '1583849095041126581',
    VOICE_CREATE: '1583850311779352686',
  }),

  ROLES: Object.freeze({
    // Les rôles de boosters sont placés juste au-dessus de ce rôle.
    BOOSTER_ANCHOR: '1583589329375207517',
    // Rôle autorisé à utiliser uniquement /timeout et /untimeout.
    TIMEOUT_MOD: '1583589534476804257',
  }),

  STATS_INTERVAL_MS: 48 * 60 * 60 * 1000,
  MAX_TIMEOUT_MS: 28 * 24 * 60 * 60 * 1000,
});
