'use strict';

const { SlashCommandBuilder, InteractionContextType, ChannelType } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { ts } = require('../../utils/discord');

module.exports = {
  blacklistable: true,
  data: new SlashCommandBuilder().setName('serverinfo').setDescription('Affiche les informations du serveur.').setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const guild = interaction.guild;
    const channels = guild.channels.cache;
    const count = (...types) => channels.filter((c) => types.includes(c.type)).size;

    await interaction.reply({
      embeds: [
        embed({
          title: guild.name,
          thumbnail: guild.iconURL({ size: 256 }) ?? undefined,
          fields: [
            { name: 'Propriétaire', value: `<@${guild.ownerId}>`, inline: true },
            { name: 'Créé', value: ts(guild.createdAt, 'D'), inline: true },
            { name: 'Membres', value: guild.memberCount.toLocaleString('fr-FR'), inline: true },
            { name: 'Salons textuels', value: String(count(ChannelType.GuildText, ChannelType.GuildAnnouncement)), inline: true },
            { name: 'Salons vocaux', value: String(count(ChannelType.GuildVoice, ChannelType.GuildStageVoice)), inline: true },
            { name: 'Rôles', value: String(guild.roles.cache.size - 1), inline: true },
            { name: 'Boosts', value: `${guild.premiumSubscriptionCount ?? 0} (niveau ${guild.premiumTier})`, inline: true },
            { name: 'Émojis', value: String(guild.emojis.cache.size), inline: true },
          ],
        }),
      ],
      allowedMentions: { parse: [] },
    });
  },
};
