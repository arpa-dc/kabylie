'use strict';

const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { fetchMember, ts } = require('../../utils/discord');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription("Affiche les informations d'un membre.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre (vous par défaut)')),

  async execute(interaction) {
    const user = interaction.options.getUser('membre') ?? interaction.user;
    const member = await fetchMember(interaction.guild, user.id);

    const roles = member ? [...member.roles.cache.values()].filter((r) => r.id !== interaction.guild.id).sort((a, b) => b.position - a.position) : [];
    const shown = roles.slice(0, 10).map((r) => `<@&${r.id}>`).join(' ');

    const fields = [
      { name: 'Identifiant', value: user.id, inline: true },
      { name: 'Type', value: user.bot ? 'Bot' : 'Membre', inline: true },
      { name: 'Compte créé', value: ts(user.createdAt, 'D'), inline: true },
    ];
    if (member) {
      fields.push({ name: 'Arrivé sur le serveur', value: ts(member.joinedAt, 'D'), inline: true });
      if (member.premiumSince) fields.push({ name: 'Booste depuis', value: ts(member.premiumSince, 'D'), inline: true });
      fields.push({ name: `Rôles (${roles.length})`, value: shown ? `${shown}${roles.length > 10 ? ' …' : ''}` : 'Aucun' });
    } else {
      fields.push({ name: 'Serveur', value: "Ce membre n'est pas sur le serveur." });
    }

    await interaction.reply({
      embeds: [embed({ title: member?.displayName ?? user.username, thumbnail: user.displayAvatarURL({ size: 256 }), fields })],
      allowedMentions: { parse: [] },
    });
  },
};
