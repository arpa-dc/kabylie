'use strict';

const { SlashCommandBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const settings = require('../../database/repositories/settings');
const boosterRoles = require('../../systems/boosterRoles');
const logs = require('../../systems/logs');
const { embed } = require('../../utils/embeds');
const { CHANNELS } = require('../../config/constants');

module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('boosterrole')
    .setDescription('Configure les rôles personnalisés des boosters.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('panel').setDescription('Republie ou met à jour le panneau.'))
    .addSubcommand((s) =>
      s
        .setName('politique')
        .setDescription("Que faire du rôle d'un membre qui ne booste plus le serveur ?")
        .addStringOption((o) =>
          o
            .setName('action')
            .setDescription('Action à appliquer')
            .setRequired(true)
            .addChoices({ name: 'Supprimer le rôle', value: 'delete' }, { name: 'Conserver le rôle', value: 'keep' }),
        ),
    ),

  async execute(interaction, client) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (interaction.options.getSubcommand() === 'panel') {
      await boosterRoles.publishPanel(client);
      await interaction.editReply({ embeds: [embed({ description: `Le panneau est à jour dans <#${CHANNELS.BOOSTER_PANEL}>.` })] });
      return;
    }

    const action = interaction.options.getString('action', true);
    await settings.set(interaction.guildId, 'booster_policy', action);
    await logs.log(interaction.guild, {
      action: 'booster_config',
      authorId: interaction.user.id,
      details: `Politique : ${action === 'delete' ? 'supprimer le rôle' : 'conserver le rôle'}`,
    });
    await interaction.editReply({
      embeds: [embed({ description: action === 'delete' ? 'Le rôle sera supprimé quand le membre cesse de booster.' : 'Le rôle sera conservé quand le membre cesse de booster.' })],
    });
  },
};
