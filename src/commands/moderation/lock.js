'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const channelLock = require('../../systems/moderation/channelLock');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { TEXT_CHANNEL_TYPES } = require('../../utils/discord');
const { assertBotPermissions } = require('../../utils/permissions');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription("Verrouille le salon actuel : les membres ne peuvent plus y écrire.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const channel = interaction.channel;
    if (!channel || !TEXT_CHANNEL_TYPES.includes(channel.type)) {
      throw new UserError("Cette commande s'utilise dans un salon textuel.");
    }
    assertBotPermissions(channel, ['ViewChannel', 'ManageChannels', 'ManageRoles']);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await channelLock.lock(channel, interaction.user.id);

    await logs.log(interaction.guild, {
      action: 'lock',
      authorId: interaction.user.id,
      details: `Salon : <#${channel.id}>`,
    });

    await interaction.editReply({ embeds: [embed({ description: 'Le salon est verrouillé.' })] });
    await channel.send({ embeds: [embed({ description: 'Ce salon est verrouillé par le staff.' })] }).catch(() => {});
  },
};
