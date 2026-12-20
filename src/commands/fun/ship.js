'use strict';

const crypto = require('node:crypto');
const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { embed } = require('../../utils/embeds');

/** Pourcentage stable : le même duo obtient toujours le même résultat, quel que soit l'ordre. */
function compatibility(idA, idB) {
  const key = [idA, idB].sort().join(':');
  return crypto.createHash('sha256').update(key).digest().readUInt16BE(0) % 101;
}

function comment(percent) {
  if (percent >= 90) return 'Une évidence.';
  if (percent >= 70) return 'Une belle entente.';
  if (percent >= 50) return 'Ça se tente.';
  if (percent >= 30) return "Il faudra y mettre du sien.";
  return 'Disons que ça manque de points communs.';
}

module.exports = {
  compatibility,
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('ship')
    .setDescription('Compatibilité humoristique entre deux membres.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre1').setDescription('Premier membre').setRequired(true))
    .addUserOption((o) => o.setName('membre2').setDescription('Second membre (vous par défaut)')),

  async execute(interaction) {
    const first = interaction.options.getUser('membre1', true);
    const second = interaction.options.getUser('membre2') ?? interaction.user;
    const percent = compatibility(first.id, second.id);
    const filled = Math.round(percent / 10);

    await interaction.reply({
      embeds: [
        embed({
          title: `${first.username} et ${second.username}`,
          description: `**${percent} %**\n${'█'.repeat(filled)}${'░'.repeat(10 - filled)}\n${comment(percent)}`,
        }),
      ],
      allowedMentions: { parse: [] },
    });
  },
};
