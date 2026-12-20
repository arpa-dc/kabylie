'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { assertBotPermissions } = require('../../utils/permissions');

const NUMBERS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

module.exports = {
  blacklistable: true,
  data: (() => {
    const builder = new SlashCommandBuilder()
      .setName('poll')
      .setDescription('Crée un sondage (2 à 5 choix).')
      .setContexts(InteractionContextType.Guild)
      .addStringOption((o) => o.setName('question').setDescription('Question').setRequired(true).setMaxLength(250));
    for (let i = 1; i <= 5; i += 1) {
      builder.addStringOption((o) => o.setName(`choix${i}`).setDescription(`Choix ${i}`).setRequired(i <= 2).setMaxLength(100));
    }
    return builder;
  })(),

  async execute(interaction) {
    assertBotPermissions(interaction.channel, ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AddReactions', 'ReadMessageHistory']);

    const question = interaction.options.getString('question', true);
    const choices = [1, 2, 3, 4, 5].map((i) => interaction.options.getString(`choix${i}`)).filter(Boolean);

    await interaction.reply({
      embeds: [embed({ title: question, description: choices.map((choice, i) => `${NUMBERS[i]} ${choice}`).join('\n\n'), footer: `/kabylie · sondage de ${interaction.user.username}` })],
      allowedMentions: { parse: [] },
    });

    const sent = await interaction.fetchReply();
    for (let i = 0; i < choices.length; i += 1) await sent.react(NUMBERS[i]);
  },
};
