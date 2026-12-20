'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const invites = require('../../systems/invites');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { fetchMember } = require('../../utils/discord');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('invitations')
    .setDescription("Affiche le nombre d'invitations d'un membre.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre (vous par défaut)')),

  async execute(interaction) {
    if (!invites.isAvailable()) {
      throw new UserError("Le suivi des invitations est indisponible : le bot a besoin de la permission « Gérer le serveur ».");
    }

    await interaction.deferReply();
    const user = interaction.options.getUser('membre') ?? interaction.user;
    const member = await fetchMember(interaction.guild, user.id);
    const { total, stillHere } = await invites.statsFor(interaction.guild, user.id);

    await interaction.editReply({
      embeds: [
        embed({
          title: `Invitations de ${member?.displayName ?? user.username}`,
          description: `*Depuis toujours :* **${total}**\n*Encore sur le serveur :* **${stillHere}**\n\n*Seules les arrivées suivies depuis l'activation du bot sont comptées dans « encore sur le serveur ».*`,
          thumbnail: user.displayAvatarURL({ size: 256 }),
        }),
      ],
      allowedMentions: { parse: [] },
    });
  },
};
