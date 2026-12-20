'use strict';

const crypto = require('node:crypto');
const { MessageFlags } = require('discord.js');
const { errorEmbed } = require('./embeds');
const logger = require('./logger');

/** Erreur attendue, dont le message peut être montré tel quel à l'utilisateur. */
class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

// Interaction expirée, déjà acquittée, message supprimé : rien à faire côté utilisateur.
const IGNORED_DISCORD_CODES = new Set([10062, 40060, 10008]);

const DISCORD_MESSAGES = {
  50013: 'Le bot ne dispose pas des permissions nécessaires pour cette action.',
  50001: "Le bot n'a pas accès à cet élément.",
  50035: 'Une valeur fournie est refusée par Discord.',
  30005: 'Le nombre maximal de rôles du serveur est atteint.',
  30013: 'Le nombre maximal de salons du serveur est atteint.',
};

/** Répond (ou répond en complément) de façon éphémère, quel que soit l'état de l'interaction. */
async function replyError(interaction, message) {
  const payload = { embeds: [errorEmbed(message)], flags: MessageFlags.Ephemeral };
  if (interaction.replied || interaction.deferred) return interaction.followUp(payload);
  return interaction.reply(payload);
}

function describe(interaction) {
  if (interaction.isChatInputCommand?.()) return `/${interaction.commandName}`;
  if (interaction.customId) return `composant ${interaction.customId}`;
  return 'interaction';
}

async function handleInteractionError(interaction, error) {
  try {
    if (interaction.isAutocomplete?.()) {
      logger.warn(`Autocomplétion en échec (${interaction.commandName}) : ${error.message}`);
      return;
    }

    if (error instanceof UserError) {
      await replyError(interaction, error.message);
      return;
    }

    if (error?.code && IGNORED_DISCORD_CODES.has(error.code)) {
      logger.warn(`Erreur Discord ignorée (${error.code}) sur ${describe(interaction)}`);
      return;
    }

    const reference = crypto.randomBytes(3).toString('hex');
    logger.error(`Erreur sur ${describe(interaction)} [${reference}]`, error);

    const friendly = DISCORD_MESSAGES[error?.code] ?? 'Une erreur est survenue.';
    await replyError(interaction, `${friendly} Référence : ${reference}`);
  } catch (secondary) {
    logger.error('Impossible de notifier une erreur à l\'utilisateur', secondary);
  }
}

module.exports = { UserError, replyError, handleInteractionError };
