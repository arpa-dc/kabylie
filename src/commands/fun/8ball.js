'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const crypto = require('node:crypto');
const { embed } = require('../../utils/embeds');

const ANSWERS = [
  'Oui, sans aucun doute.', 'Tout indique que oui.', 'Très probablement.', 'Les signes sont favorables.',
  'Oui, mais ne comptez pas dessus aveuglément.', 'Probablement.', "C'est plutôt bien parti.", 'Réponse floue, réessayez.',
  'Impossible à dire pour le moment.', 'Concentrez-vous et redemandez.', 'Mieux vaut ne pas vous répondre maintenant.',
  'Ne comptez pas là-dessus.', 'Ma réponse est non.', 'Mes sources disent non.', 'Les perspectives ne sont pas bonnes.',
  'Très peu probable.', 'Certainement pas.', 'Il y a de fortes chances.', 'Je ne le pense pas.', 'Absolument.',
];

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('8ball')
    .setDescription('Posez une question, la boule magique répond.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('question').setDescription('Votre question').setRequired(true).setMaxLength(200)),

  async execute(interaction) {
    const question = interaction.options.getString('question', true);
    await interaction.reply({
      embeds: [embed({ title: '8ball', fields: [{ name: 'Question', value: question }, { name: 'Réponse', value: ANSWERS[crypto.randomInt(ANSWERS.length)] }] })],
      allowedMentions: { parse: [] },
    });
  },
};
