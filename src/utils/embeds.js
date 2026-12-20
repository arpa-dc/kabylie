'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLOR, FOOTER } = require('../config/constants');

/**
 * Point d'entrée unique pour toutes les embeds du bot.
 * Impose la charte : blanc (#FFFFFF), footer discret "/kabylie".
 * `color` et `footer` ne sont surchargeables que pour les panneaux de tickets personnalisables.
 */
function embed({ title, description, fields, thumbnail, image, footer, color, timestamp = false } = {}) {
  const built = new EmbedBuilder().setColor(color ?? COLOR);

  if (title) built.setTitle(String(title).slice(0, 256));
  if (description) built.setDescription(String(description).slice(0, 4096));

  if (Array.isArray(fields) && fields.length > 0) {
    built.addFields(
      fields.slice(0, 25).map((field) => ({
        name: String(field.name).slice(0, 256),
        value: String(field.value || '—').slice(0, 1024),
        inline: field.inline ?? false,
      })),
    );
  }

  if (thumbnail) built.setThumbnail(thumbnail);
  if (image) built.setImage(image);
  if (footer !== false) built.setFooter({ text: String(footer || FOOTER).slice(0, 2048) });
  if (timestamp) built.setTimestamp(timestamp === true ? new Date() : timestamp);

  return built;
}

/** Message court de confirmation ou d'information. */
function notice(description, options = {}) {
  return embed({ description, ...options });
}

/** Message d'erreur sobre (toujours blanc, conformément à la charte). */
function errorEmbed(description) {
  return embed({ title: 'Action impossible', description });
}

module.exports = { embed, notice, errorEmbed };
