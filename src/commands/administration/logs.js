'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const settings = require('../../database/repositories/settings');
const { CATEGORIES } = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { TEXT_CHANNEL_TYPES } = require('../../utils/discord');
const { assertBotPermissions } = require('../../utils/permissions');

const CHOICES = [{ name: 'Toutes les catégories (par défaut)', value: 'default' }, ...Object.entries(CATEGORIES).map(([value, name]) => ({ name, value }))];
const LABELS = { default: 'Par défaut', ...CATEGORIES };

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('logs')
    .setDescription('Configure les salons de logs.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName('definir')
        .setDescription('Définit le salon de logs.')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon de destination').addChannelTypes(...TEXT_CHANNEL_TYPES).setRequired(true))
        .addStringOption((o) => o.setName('categorie').setDescription('Catégorie de logs').addChoices(...CHOICES)),
    )
    .addSubcommand((s) =>
      s
        .setName('retirer')
        .setDescription('Retire le salon de logs.')
        .addStringOption((o) => o.setName('categorie').setDescription('Catégorie de logs').addChoices(...CHOICES)),
    )
    .addSubcommand((s) => s.setName('afficher').setDescription('Affiche la configuration actuelle.')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const map = { ...((await settings.get(guildId, 'log_channels', {})) ?? {}) };

    if (sub === 'definir') {
      const channel = interaction.options.getChannel('salon', true);
      const category = interaction.options.getString('categorie') ?? 'default';
      assertBotPermissions(channel, ['ViewChannel', 'SendMessages', 'EmbedLinks']);
      map[category] = channel.id;
      await settings.set(guildId, 'log_channels', map);
      await interaction.reply({
        embeds: [embed({ description: `Logs « ${LABELS[category]} » : <#${channel.id}>.` })],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'retirer') {
      const category = interaction.options.getString('categorie') ?? 'default';
      delete map[category];
      await settings.set(guildId, 'log_channels', map);
      await interaction.reply({
        embeds: [embed({ description: `Logs « ${LABELS[category]} » : salon retiré.` })],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const lines = Object.keys(LABELS).map((key) => `${LABELS[key]} : ${map[key] ? `<#${map[key]}>` : '—'}`);
    await interaction.reply({
      embeds: [embed({ title: 'Salons de logs', description: lines.join('\n') })],
      flags: MessageFlags.Ephemeral,
    });
  },
};
