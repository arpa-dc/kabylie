'use strict';

const { Events } = require('discord.js');
const env = require('../config/env');
const router = require('../components/router');
const logger = require('../utils/logger');
const { UserError, handleInteractionError } = require('../utils/errors');
const { assertAccess, assertNotBlacklisted } = require('../utils/permissions');

module.exports = {
  name: Events.InteractionCreate,
  async execute(client, interaction) {
    try {
      if (interaction.guildId !== env.GUILD_ID) {
        throw new UserError('Ce bot est réservé au serveur /kabylie.');
      }

      if (interaction.isAutocomplete()) {
        const command = client.commands.get(interaction.commandName);
        if (typeof command?.autocomplete === 'function') await command.autocomplete(interaction, client);
        return;
      }

      if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (!command) throw new UserError('Commande inconnue.');

        // Contrôles côté serveur, à chaque exécution.
        assertAccess(interaction, command.access ?? 'everyone');
        if (command.blacklistable) await assertNotBlacklisted(interaction);

        logger.debug(`/${interaction.commandName} par ${interaction.user.id}`);
        await command.execute(interaction, client);
        return;
      }

      if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
        await router.dispatch(interaction, client);
      }
    } catch (error) {
      await handleInteractionError(interaction, error);
    }
  },
};
