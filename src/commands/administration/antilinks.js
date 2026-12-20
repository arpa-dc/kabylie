'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, ChannelType } = require('discord.js');
const repo = require('../../database/repositories/antilinks');
const antiLinks = require('../../systems/antiLinks');
const { normalizeDomain } = require('../../systems/antiLinks/detect');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');

const addRemove = (group, label, addOption) =>
  group
    .addSubcommand((s) => addOption(s.setName('ajouter').setDescription(`Ajoute à la liste blanche (${label}).`)))
    .addSubcommand((s) => addOption(s.setName('retirer').setDescription(`Retire de la liste blanche (${label}).`)));

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('antilinks')
    .setDescription('Configure le système anti-liens.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('etat').setDescription('Affiche la configuration.'))
    .addSubcommand((s) =>
      s.setName('activer').setDescription('Active ou désactive le système.').addBooleanOption((o) => o.setName('actif').setDescription('Activé').setRequired(true)),
    )
    .addSubcommandGroup((g) =>
      addRemove(g.setName('domaine').setDescription('Domaines autorisés.'), 'domaine', (s) =>
        s.addStringOption((o) => o.setName('domaine').setDescription('Exemple : youtube.com').setRequired(true).setMaxLength(253)),
      ),
    )
    .addSubcommandGroup((g) =>
      addRemove(g.setName('salon').setDescription('Salons exemptés.'), 'salon', (s) =>
        s.addChannelOption((o) =>
          o
            .setName('salon')
            .setDescription('Salon, fil ou catégorie')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.PublicThread)
            .setRequired(true),
        ),
      ),
    )
    .addSubcommandGroup((g) =>
      addRemove(g.setName('role').setDescription('Rôles exemptés.'), 'rôle', (s) =>
        s.addRoleOption((o) => o.setName('role').setDescription('Rôle').setRequired(true)),
      ),
    ),

  async execute(interaction) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    let summary;

    if (!group && sub === 'etat') {
      const config = await repo.get(guildId);
      const list = (items, format) => (items.length ? items.map(format).join(', ') : '—');
      await interaction.reply({
        embeds: [
          embed({
            title: 'Anti-liens',
            fields: [
              { name: 'État', value: config.enabled ? 'Activé' : 'Désactivé', inline: true },
              { name: 'Sanction', value: 'Suppression + exclusion de 1 minute', inline: true },
              { name: 'Domaines autorisés', value: list(config.whitelist_domains, (d) => d) },
              { name: 'Salons exemptés', value: list(config.whitelist_channels, (id) => `<#${id}>`) },
              { name: 'Rôles exemptés', value: list(config.whitelist_roles, (id) => `<@&${id}>`) },
            ],
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!group && sub === 'activer') {
      const enabled = interaction.options.getBoolean('actif', true);
      await repo.setEnabled(guildId, enabled);
      summary = enabled ? 'Système activé.' : 'Système désactivé.';
    } else {
      const kind = { domaine: 'domains', salon: 'channels', role: 'roles' }[group];
      let value;
      let label;
      if (group === 'domaine') {
        value = normalizeDomain(interaction.options.getString('domaine', true));
        if (!value) throw new UserError('Domaine invalide. Exemple : youtube.com');
        label = value;
      } else if (group === 'salon') {
        value = interaction.options.getChannel('salon', true).id;
        label = `<#${value}>`;
      } else {
        value = interaction.options.getRole('role', true).id;
        label = `<@&${value}>`;
      }

      if (sub === 'ajouter') {
        if (!(await repo.addToList(guildId, kind, value))) throw new UserError('Cette valeur figure déjà dans la liste.');
        summary = `${label} ajouté à la liste blanche.`;
      } else {
        if (!(await repo.removeFromList(guildId, kind, value))) throw new UserError('Cette valeur ne figure pas dans la liste.');
        summary = `${label} retiré de la liste blanche.`;
      }
    }

    antiLinks.invalidateConfig();
    await logs.log(interaction.guild, { action: 'antilinks_config', authorId: interaction.user.id, details: summary });
    await interaction.reply({ embeds: [embed({ description: summary })], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  },
};
