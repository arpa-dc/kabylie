'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const blacklist = require('../../database/repositories/blacklist');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { fetchMember } = require('../../utils/discord');
const { resolveTarget } = require('../../utils/moderation');
const { assertCanModerate } = require('../../utils/permissions');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('bl')
    .setDescription('Ajoute un membre à la blacklist du bot.')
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

    const member = await fetchMember(interaction.guild, target.id);
    if (member) assertCanModerate(interaction, member);

    const entry = await blacklist.add({
      guildId: interaction.guildId,
      userId: target.id,
      reason,
      authorId: interaction.user.id,
    });
    if (!entry) throw new UserError('Ce membre est déjà dans la blacklist.');

    await logs.log(interaction.guild, {
      action: 'bl',
      authorId: interaction.user.id,
      targetId: target.id,
      reason,
    });

    await interaction.editReply({ embeds: [embed({ description: `<@${target.id}> a été ajouté à la blacklist.` })] });
  },
};
