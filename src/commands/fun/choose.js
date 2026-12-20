'use strict';

const crypto = require('node:crypto');
const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { truncate } = require('../../utils/discord');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('choose')
    .setDescription('Choisit au hasard parmi plusieurs propositions.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('options').setDescription('Propositions séparées par une virgule ou « | »').setRequired(true).setMaxLength(500)),

  async execute(interaction) {
    const items = interaction.options
      .getString('options', true)
      .split(/[,|]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (items.length < 2) throw new UserError('Indiquez au moins deux propositions, séparées par une virgule.');
    if (items.length > 25) throw new UserError('25 propositions au maximum.');

    await interaction.reply({
      embeds: [embed({ title: 'Mon choix', description: `**${truncate(items[crypto.randomInt(items.length)], 200)}**` })],
      allowedMentions: { parse: [] },
    });
  },
};
