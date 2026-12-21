'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const blacklist = require('../../database/repositories/blacklist');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { fetchMember } = require('../../utils/discord');
const { auditReason, resolveTarget, isBanned } = require('../../utils/moderation');
const { assertBotPermissions, assertCanModerate } = require('../../utils/permissions');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('bl')
    .setDescription('Blackliste un membre : bannissement du serveur et accès coupé aux fonctionnalités du bot.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('membre').setDescription('Membre concerné'))
    .addStringOption((o) => o.setName('id').setDescription("Identifiant (pour quelqu'un qui a quitté le serveur)").setMaxLength(20))
    .addStringOption((o) => o.setName('raison').setDescription('Raison (facultatif)').setMaxLength(400)),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const target = resolveTarget(interaction);
    const reason = interaction.options.getString('raison');

    if (target.id === interaction.user.id) throw new UserError('Vous ne pouvez pas vous blacklister vous-même.');
    if (target.id === interaction.client.user.id || target.user?.bot) throw new UserError('Un bot ne peut pas être blacklisté.');

    const guild = interaction.guild;
    const member = await fetchMember(guild, target.id);
    if (member) assertCanModerate(interaction, member);
    assertBotPermissions(guild, ['BanMembers']);
    if (member && !member.bannable) throw new UserError('Je ne peux pas bannir ce membre : son rôle est supérieur ou égal au mien.');

    const alreadyBanned = await isBanned(guild, target.id);
    const entry = await blacklist.add({
      guildId: interaction.guildId,
      userId: target.id,
      reason,
      authorId: interaction.user.id,
    });
    if (!entry && alreadyBanned) throw new UserError('Ce membre est déjà blacklisté et banni.');

    if (!alreadyBanned) {
      try {
        await guild.members.ban(target.id, { reason: auditReason(interaction, reason) });
      } catch (error) {
        if (entry) await blacklist.remove(interaction.guildId, target.id); // pas de blacklist sans bannissement
        throw error;
      }
    }

    await logs.log(guild, {
      action: 'bl',
      authorId: interaction.user.id,
      targetId: target.id,
      reason,
      details: alreadyBanned ? 'Déjà banni du serveur' : 'Banni du serveur',
    });

    await interaction.editReply({
      embeds: [embed({ description: `<@${target.id}> a été ajouté à la blacklist et banni du serveur.` })],
    });
  },
};
