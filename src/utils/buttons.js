'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const STYLES = {
  secondary: ButtonStyle.Secondary,
  danger: ButtonStyle.Danger,
  success: ButtonStyle.Success,
  primary: ButtonStyle.Primary,
  link: ButtonStyle.Link,
};

/**
 * Bouton sobre : gris par défaut.
 * danger = actions destructives uniquement, success = confirmations importantes uniquement.
 */
function button({ id, label, style = 'secondary', disabled = false, emoji, url }) {
  const resolved = STYLES[style];
  if (!resolved) throw new Error(`Style de bouton inconnu : ${style}`);

  const built = new ButtonBuilder().setLabel(String(label).slice(0, 80)).setStyle(resolved).setDisabled(disabled);

  if (resolved === ButtonStyle.Link) built.setURL(url);
  else built.setCustomId(id);

  if (emoji) built.setEmoji(emoji);
  return built;
}

function row(...components) {
  return new ActionRowBuilder().addComponents(...components.flat());
}

module.exports = { button, row };
