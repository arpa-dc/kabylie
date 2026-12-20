'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const statistics = require('../../systems/statistics');
const { embed } = require('../../utils/embeds');
const { CHANNELS } = require('../../config/constants');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Gère le panneau de statistiques.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('actualiser').setDescription('Actualise immédiatement le panneau de statistiques.')),

  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const message = await statistics.update(client);
    await interaction.editReply({
      embeds: [
        embed({
          description: message
            ? `Le panneau a été actualisé dans <#${CHANNELS.STATS}>.`
            : 'Une actualisation est déjà en cours. Réessayez dans un instant.',
        }),
      ],
    });
  },
};
