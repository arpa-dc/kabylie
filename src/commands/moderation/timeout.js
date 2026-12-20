'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { MAX_TIMEOUT_MS } = require('../../config/constants');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { parseDuration, formatDuration } = require('../../utils/duration');
const { fetchMember } = require('../../utils/discord');
const { auditReason } = require('../../utils/moderation');
const { assertBotPermissions, assertCanModerate } = require('../../utils/permissions');

module.exports = {
  // Pas de permissions par défaut : le rôle supplémentaire doit voir la commande. Le contrôle réel est dans le code.
  access: 'timeoutMod',
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Exclut temporairement un membre.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre concerné').setRequired(true))
    .addStringOption((o) =>
      o.setName('duree').setDescription('Durée : 10m, 2h, 1d... (28 jours maximum)').setRequired(true).setMaxLength(20),
    )
    .addStringOption((o) => o.setName('raison').setDescription('Raison (facultatif)').setMaxLength(400)),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const user = interaction.options.getUser('membre', true);
    const reason = interaction.options.getString('raison');
    const duration = parseDuration(interaction.options.getString('duree', true));
    if (!duration) throw new UserError('Durée invalide. Exemples : 30m, 2h, 1d.');
    if (duration > MAX_TIMEOUT_MS) throw new UserError('La durée maximale est de 28 jours.');

    const target = await fetchMember(interaction.guild, user.id);
    assertCanModerate(interaction, target);
    if (target.permissions.has(PermissionFlagsBits.Administrator)) {
      throw new UserError('Un administrateur ne peut pas être exclu temporairement.');
    }
    assertBotPermissions(interaction.guild, ['ModerateMembers']);
    if (!target.moderatable) throw new UserError("Je ne peux pas sanctionner ce membre.");

    await target.timeout(duration, auditReason(interaction, reason));

    await logs.log(interaction.guild, {
      action: 'timeout',
      authorId: interaction.user.id,
      targetId: target.id,
      reason,
      details: `Durée : ${formatDuration(duration)}`,
      metadata: { durationMs: duration },
    });

    await interaction.editReply({
      embeds: [embed({ description: `<@${target.id}> est exclu temporairement pour ${formatDuration(duration)}.` })],
    });
  },
};
