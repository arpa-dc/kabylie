'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const settings = require('../../database/repositories/settings');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');

const KEY = 'voice_staff_roles';

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('voice')
    .setDescription('Configure les salons vocaux temporaires.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommandGroup((g) =>
      g
        .setName('staff')
        .setDescription('Rôles autorisés à gérer tous les salons temporaires.')
        .addSubcommand((s) => s.setName('ajouter').setDescription('Ajoute un rôle.').addRoleOption((o) => o.setName('role').setDescription('Rôle').setRequired(true)))
        .addSubcommand((s) => s.setName('retirer').setDescription('Retire un rôle.').addRoleOption((o) => o.setName('role').setDescription('Rôle').setRequired(true)))
        .addSubcommand((s) => s.setName('liste').setDescription('Affiche les rôles configurés.')),
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const roles = [...((await settings.get(interaction.guildId, KEY, [])) ?? [])];

    if (sub === 'liste') {
      await interaction.reply({
        embeds: [embed({ title: 'Staff des salons vocaux', description: roles.length ? roles.map((id) => `<@&${id}>`).join('\n') : 'Aucun rôle configuré.' })],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const role = interaction.options.getRole('role', true);
    if (sub === 'ajouter') {
      if (roles.includes(role.id)) throw new UserError('Ce rôle est déjà configuré.');
      roles.push(role.id);
    } else {
      if (!roles.includes(role.id)) throw new UserError("Ce rôle n'est pas configuré.");
      roles.splice(roles.indexOf(role.id), 1);
    }
    await settings.set(interaction.guildId, KEY, roles);

    await logs.log(interaction.guild, {
      action: 'voice_config',
      authorId: interaction.user.id,
      details: `${sub === 'ajouter' ? 'Ajout' : 'Retrait'} du rôle <@&${role.id}> (staff vocal)`,
    });
    await interaction.reply({
      embeds: [embed({ description: `Rôle <@&${role.id}> ${sub === 'ajouter' ? 'ajouté au' : 'retiré du'} staff des salons vocaux. Il s'applique aux nouveaux salons.` })],
      flags: MessageFlags.Ephemeral,
    });
  },
};
