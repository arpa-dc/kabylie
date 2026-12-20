'use strict';

const { Events } = require('discord.js');
const env = require('../config/env');
const logger = require('../utils/logger');
const scheduler = require('../scheduler');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    logger.info(`Connecté à Discord en tant que ${client.user.tag}`);

    if (!client.guilds.cache.has(env.GUILD_ID)) {
      logger.warn(`Le bot n'est pas présent sur le serveur ${env.GUILD_ID}. Invitez-le avant de continuer.`);
    }

    for (const system of client.systems) {
      if (typeof system.onReady !== 'function') continue;
      try {
        await system.onReady(client);
      } catch (error) {
        logger.error(`Échec de l'initialisation du système ${system.name}`, error);
      }
    }

    scheduler.start(client);
  },
};
