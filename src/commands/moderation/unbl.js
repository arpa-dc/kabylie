'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const blacklist = require('../../database/repositories/blacklist');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { auditReason, resolveTarget } = require('../../utils/moderation');
const { assertBotPermissions } = require('../../utils/permissions');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('unbl')
    .setDescription('Retire un membre de la blacklist et le débannit du serveur.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre concerné'))
    .addStringOption((o) => o.setName('id').setDescription("Identifiant (pour quelqu'un qui a quitté le serveur)").setMaxLength(20))
    .addStringOption((o) => o.setName('raison').setDescription('Raison (facultatif)').setMaxLength(400)),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const target = resolveTarget(interaction);
    const reason = interaction.options.getString('raison');

    assertBotPermissions(interaction.guild, ['BanMembers']);
    const removed = await blacklist.remove(interaction.guildId, target.id);

    let unbanned = false;
    try {
      await interaction.guild.members.unban(target.id, auditReason(interaction, reason));
      unbanned = true;
    } catch (error) {
      if (error.code !== 10026) throw error; // 10026 : le membre n'était pas banni
    }
    if (!removed && !unbanned) throw new UserError("Ce membre n'est pas dans la blacklist et n'est pas banni.");

    await logs.log(interaction.guild, {
      action: 'unbl',
      authorId: interaction.user.id,
      targetId: target.id,
      reason,
      details: unbanned ? 'Débanni du serveur' : 'Non banni',
    });

    await interaction.editReply({
      embeds: [embed({ description: `<@${target.id}> a été retiré de la blacklist${unbanned ? ' et débanni du serveur' : ''}.` })],
    });
  },
};
