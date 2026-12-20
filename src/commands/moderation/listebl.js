'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { buildPage } = require('../../systems/moderation/blacklistView');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('listebl')
    .setDescription('Affiche la blacklist du bot.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    await interaction.reply({ ...(await buildPage(interaction.guildId, 0)), flags: MessageFlags.Ephemeral });
  },
};
