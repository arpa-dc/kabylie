'use strict';

const { ActionRowBuilder, UserSelectMenuBuilder } = require('discord.js');
const { embed } = require('../../utils/embeds');
const { button, row } = require('../../utils/buttons');
const { customId } = require('../../utils/customId');

const DEFAULT_WELCOME = 'Bonjour {user},\nUn membre du staff vous répondra dès que possible. Décrivez votre demande avec le plus de détails possible.';
const DEFAULT_CLOSE = 'Ce ticket est fermé. Le staff peut le réouvrir ou le supprimer.';

/** Remplace {user}, {category} et {staff} dans un message personnalisé. */
function fill(template, { user, category, staff }) {
  return String(template)
    .replaceAll('{user}', user)
    .replaceAll('{category}', category)
    .replaceAll('{staff}', staff || 'le staff');
}

/** Message du panneau : embed 100 % personnalisable + un bouton par catégorie. */
function panelPayload(panel, categories) {
  const buttons = categories.slice(0, 25).map((category) =>
    button({
      id: customId('ticket', 'open', category.id),
      label: category.button_label,
      style: category.button_style,
      emoji: category.button_emoji || undefined,
    }),
  );
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(row(...buttons.slice(i, i + 5)));

  return {
    embeds: [
      embed({
        title: panel.title,
        description: panel.description,
        footer: panel.footer || undefined,
        color: panel.color,
        image: panel.image_url || undefined,
        thumbnail: panel.thumbnail_url || undefined,
      }),
    ],
    components: rows,
    allowedMentions: { parse: [] },
  };
}

function userSelect(action, placeholder) {
  return new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder().setCustomId(customId('ticket', action)).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1),
  );
}

/** Boutons de gestion d'un ticket, selon son état. */
function manageComponents(status) {
  if (status === 'closed') {
    return [
      row(
        button({ id: customId('ticket', 'reopen'), label: 'Réouvrir' }),
        button({ id: customId('ticket', 'transcript'), label: 'Transcription' }),
        button({ id: customId('ticket', 'info'), label: 'Informations' }),
        button({ id: customId('ticket', 'delete'), label: 'Supprimer', style: 'danger' }),
      ),
    ];
  }
  return [
    row(
      button({ id: customId('ticket', 'close'), label: 'Fermer' }),
      button({ id: customId('ticket', 'claim'), label: 'Réclamer' }),
      button({ id: customId('ticket', 'unclaim'), label: 'Libérer' }),
      button({ id: customId('ticket', 'info'), label: 'Informations' }),
      button({ id: customId('ticket', 'transcript'), label: 'Transcription' }),
    ),
    userSelect('add', 'Ajouter un membre au ticket'),
    userSelect('remove', 'Retirer un membre du ticket'),
  ];
}

function welcomePayload({ ticket, category, ownerId, staffRoleIds }) {
  const staffMentions = staffRoleIds.map((id) => `<@&${id}>`).join(' ');
  const description = fill(category.welcome_message || DEFAULT_WELCOME, {
    user: `<@${ownerId}>`,
    category: category.name,
    staff: staffMentions,
  });
  return {
    content: [`<@${ownerId}>`, staffMentions].filter(Boolean).join(' '),
    embeds: [embed({ title: category.welcome_title || category.name, description, timestamp: true })],
    components: manageComponents('open'),
    allowedMentions: { users: [ownerId], roles: staffRoleIds },
  };
}

/** Nom de salon valide : minuscules, tirets, 100 caractères maximum. */
function channelName(template, { user, id, category }) {
  const raw = fill(template || 'ticket-{user}', { user, category, staff: '' }).replaceAll('{id}', String(id));
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90);
  return cleaned || `ticket-${id}`;
}

module.exports = { DEFAULT_CLOSE, panelPayload, manageComponents, welcomePayload, channelName, fill };
