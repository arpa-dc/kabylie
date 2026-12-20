'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const repo = require('../../database/repositories/giveaways');
const service = require('../../systems/giveaways/service');
const { embed, notice } = require('../../utils/embeds');
const { UserError } = require('../../utils/errors');
const { parseDuration, formatDuration } = require('../../utils/duration');
const { TEXT_CHANNEL_TYPES, ts, truncate } = require('../../utils/discord');
const { assertBotPermissions } = require('../../utils/permissions');

const MIN_DURATION = 30_000;
const MAX_DURATION = 60 * 24 * 60 * 60 * 1000;

const idOption = (o) => o.setName('id').setDescription('Giveaway concerné').setRequired(true).setAutocomplete(true);

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Gère les giveaways.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName('create')
        .setDescription('Crée un giveaway.')
        .addStringOption((o) => o.setName('lot').setDescription('Lot à gagner').setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName('duree').setDescription('Durée : 30m, 2h, 1d...').setRequired(true).setMaxLength(20))
        .addIntegerOption((o) => o.setName('gagnants').setDescription('Nombre de gagnants (1 par défaut)').setMinValue(1).setMaxValue(25))
        .addStringOption((o) => o.setName('description').setDescription('Description (facultatif)').setMaxLength(1000))
        .addChannelOption((o) => o.setName('salon').setDescription('Salon de publication (salon actuel par défaut)').addChannelTypes(...TEXT_CHANNEL_TYPES)),
    )
    .addSubcommand((s) => s.setName('end').setDescription('Termine un giveaway immédiatement.').addIntegerOption(idOption))
    .addSubcommand((s) =>
      s
        .setName('reroll')
        .setDescription('Relance le tirage au sort.')
        .addIntegerOption(idOption)
        .addIntegerOption((o) => o.setName('gagnants').setDescription('Nombre de nouveaux gagnants').setMinValue(1).setMaxValue(25)),
    )
    .addSubcommand((s) => s.setName('cancel').setDescription('Annule un giveaway.').addIntegerOption(idOption))
    .addSubcommand((s) => s.setName('list').setDescription('Liste les giveaways en cours.')),

  async autocomplete(interaction) {
    const sub = interaction.options.getSubcommand();
    const status = sub === 'reroll' ? 'ended' : 'active';
    const typed = String(interaction.options.getFocused()).toLowerCase();

    const rows = await repo.listByStatus(interaction.guildId, status, 25);
    const choices = rows
      .filter((g) => `${g.id} ${g.prize}`.toLowerCase().includes(typed))
      .map((g) => ({ name: truncate(`#${g.id} · ${g.prize}`, 100), value: g.id }));
    await interaction.respond(choices.slice(0, 25));
  },

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'create') {
      const channel = interaction.options.getChannel('salon') ?? interaction.channel;
      if (!channel || !TEXT_CHANNEL_TYPES.includes(channel.type)) throw new UserError('Choisissez un salon textuel.');
      assertBotPermissions(channel, ['ViewChannel', 'SendMessages', 'EmbedLinks']);

      const durationMs = parseDuration(interaction.options.getString('duree', true));
      if (!durationMs) throw new UserError('Durée invalide. Exemples : 30m, 2h, 1d.');
      if (durationMs < MIN_DURATION) throw new UserError('La durée minimale est de 30 secondes.');
      if (durationMs > MAX_DURATION) throw new UserError('La durée maximale est de 60 jours.');

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const giveaway = await service.create(interaction, {
        channel,
        prize: interaction.options.getString('lot', true).trim(),
        description: interaction.options.getString('description')?.trim() || null,
        winnerCount: interaction.options.getInteger('gagnants') ?? 1,
        durationMs,
      });
      await interaction.editReply({
        embeds: [notice(`Giveaway #${giveaway.id} publié dans <#${channel.id}>. Fin dans ${formatDuration(durationMs)}.`)],
      });
      return;
    }

    if (sub === 'list') {
      const active = await repo.listByStatus(interaction.guildId, 'active', 25);
      const description =
        active.length === 0
          ? 'Aucun giveaway en cours.'
          : active
              .map((g) => `**#${g.id}** · ${truncate(g.prize, 60)}\n<#${g.channel_id}> · fin ${ts(g.ends_at, 'R')} · ${g.entries} participant(s)`)
              .join('\n\n');
      await interaction.reply({ embeds: [embed({ title: 'Giveaways en cours', description })], flags: MessageFlags.Ephemeral });
      return;
    }

    const id = interaction.options.getInteger('id', true);
    const giveaway = await repo.get(id, interaction.guildId);
    if (!giveaway) throw new UserError('Giveaway introuvable.');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === 'end') {
      const ended = await service.end(client, id);
      if (!ended) throw new UserError("Ce giveaway n'est plus actif.");
      await interaction.editReply({ embeds: [notice(`Le giveaway #${id} est terminé.`)] });
    } else if (sub === 'cancel') {
      await service.cancel(client, interaction, id);
      await interaction.editReply({ embeds: [notice(`Le giveaway #${id} est annulé.`)] });
    } else if (sub === 'reroll') {
      const winners = await service.reroll(client, interaction, giveaway, interaction.options.getInteger('gagnants'));
      await interaction.editReply({ embeds: [notice(`Nouveau tirage effectué : ${winners.map((w) => `<@${w}>`).join(', ')}.`)] });
    }
  },
};
