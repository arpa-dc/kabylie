'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags } = require('discord.js');
const db = require('../../database/connection');
const { embed } = require('../../utils/embeds');
const { formatDuration } = require('../../utils/duration');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription("Affiche l'état du bot et de la base de données.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild),

  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const start = process.hrtime.bigint();
    await db.query('SELECT 1');
    const dbMs = Number(process.hrtime.bigint() - start) / 1e6;

    await interaction.editReply({
      embeds: [
        embed({
          title: 'État du bot',
          fields: [
            { name: 'Gateway', value: `${Math.round(client.ws.ping)} ms`, inline: true },
            { name: 'Base de données', value: `${Math.round(dbMs)} ms`, inline: true },
            { name: 'Disponibilité', value: formatDuration(process.uptime() * 1000), inline: true },
          ],
          timestamp: true,
        }),
      ],
    });
  },
};
