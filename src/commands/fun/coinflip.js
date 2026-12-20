'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const crypto = require('node:crypto');
const { embed } = require('../../utils/embeds');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder().setName('coinflip').setDescription('Pile ou face.').setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    await interaction.reply({ embeds: [embed({ title: 'Pile ou face', description: crypto.randomInt(2) === 0 ? 'Pile' : 'Face' })] });
  },
};
