'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { fetchMember } = require('../../utils/discord');
const { auditReason } = require('../../utils/moderation');
const { assertBotPermissions, assertCanModerate } = require('../../utils/permissions');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulse un membre du serveur.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre concerné').setRequired(true))
    .addStringOption((o) => o.setName('raison').setDescription('Raison (facultatif)').setMaxLength(400)),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const user = interaction.options.getUser('membre', true);
    const reason = interaction.options.getString('raison');

    const target = await fetchMember(interaction.guild, user.id);
    assertCanModerate(interaction, target);
    assertBotPermissions(interaction.guild, ['KickMembers']);
    if (!target.kickable) throw new UserError('Je ne peux pas expulser ce membre.');

    await target.kick(auditReason(interaction, reason));

    await logs.log(interaction.guild, {
      action: 'kick',
      authorId: interaction.user.id,
      targetId: user.id,
      reason,
    });

    await interaction.editReply({ embeds: [embed({ description: `<@${user.id}> a été expulsé du serveur.` })] });
  },
};
