'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const crypto = require('node:crypto');
const { embed } = require('../../utils/embeds');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('dice')
    .setDescription('Lance un dé.')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('faces').setDescription('Nombre de faces (6 par défaut)').setMinValue(2).setMaxValue(1000)),

  async execute(interaction) {
    const faces = interaction.options.getInteger('faces') ?? 6;
    await interaction.reply({ embeds: [embed({ title: `Dé à ${faces} faces`, description: `Résultat : **${crypto.randomInt(1, faces + 1)}**` })] });
  },
};
