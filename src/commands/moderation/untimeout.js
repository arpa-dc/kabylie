'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags } = require('discord.js');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { fetchMember } = require('../../utils/discord');
const { auditReason } = require('../../utils/moderation');
const { assertBotPermissions, assertCanModerate } = require('../../utils/permissions');

module.exports = {
  access: 'timeoutMod',
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription("Retire l'exclusion temporaire d'un membre.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre concerné').setRequired(true))
    .addStringOption((o) => o.setName('raison').setDescription('Raison (facultatif)').setMaxLength(400)),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const user = interaction.options.getUser('membre', true);
    const reason = interaction.options.getString('raison');

    const target = await fetchMember(interaction.guild, user.id);
    assertCanModerate(interaction, target);
    assertBotPermissions(interaction.guild, ['ModerateMembers']);
    if (!target.isCommunicationDisabled()) throw new UserError("Ce membre n'est pas exclu temporairement.");

    await target.timeout(null, auditReason(interaction, reason));

    await logs.log(interaction.guild, {
      action: 'untimeout',
      authorId: interaction.user.id,
      targetId: target.id,
      reason,
    });

    await interaction.editReply({ embeds: [embed({ description: `L'exclusion de <@${target.id}> a été levée.` })] });
  },
};
