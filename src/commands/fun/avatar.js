'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { embed } = require('../../utils/embeds');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('avatar')
    .setDescription("Affiche l'avatar d'un membre.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre (vous par défaut)')),

  async execute(interaction) {
    const user = interaction.options.getUser('membre') ?? interaction.user;
    const url = user.displayAvatarURL({ size: 1024 });
    await interaction.reply({
      embeds: [embed({ title: user.username, description: `[Ouvrir en grand](${url})`, image: url })],
    });
  },
};
