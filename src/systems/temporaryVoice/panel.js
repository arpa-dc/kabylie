'use strict';

const { ActionRowBuilder, UserSelectMenuBuilder } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');

function select(action, placeholder) {
  return new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder().setCustomId(customId('voice', action)).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1),
  );
}

/** Composants du panneau : constants, donc valides après un redémarrage. */
function components() {
  return [
    row(
      button({ id: customId('voice', 'rename'), label: 'Nom' }),
      button({ id: customId('voice', 'limit'), label: 'Limite' }),
      button({ id: customId('voice', 'lock'), label: 'Verrouiller' }),
      button({ id: customId('voice', 'unlock'), label: 'Déverrouiller' }),
      button({ id: customId('voice', 'info'), label: 'Informations' }),
    ),
    select('ban', 'Bannir un membre du salon'),
    select('unban', 'Débannir un membre'),
    select('allow', 'Autoriser un membre'),
    select('revoke', "Retirer l'autorisation d'un membre"),
  ];
}

function payload(ownerId) {
  return {
    embeds: [
      embed({
        title: 'Gestion du salon',
        description: `Propriétaire : <@${ownerId}>\nSeul le propriétaire peut gérer ce salon.`,
      }),
    ],
    components: components(),
    allowedMentions: { parse: [] },
  };
}

module.exports = { components, payload };
