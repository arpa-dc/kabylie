'use strict';

const { UserError } = require('./errors');

const SNOWFLAKE = /^\d{17,20}$/;

/** Raison inscrite dans le journal d'audit Discord (512 caractères maximum). */
function auditReason(interaction, reason) {
  const suffix = reason ? ` : ${reason}` : '';
  return `${interaction.user.tag}${suffix}`.slice(0, 512);
}

/** Cible d'une commande : option "membre" (utilisateur) ou option "id" (pour un ancien membre). */
function resolveTarget(interaction) {
  const user = interaction.options.getUser('membre');
  if (user) return { id: user.id, user };

  const rawId = interaction.options.getString('id')?.trim();
  if (!rawId) throw new UserError('Indiquez un membre ou un identifiant.');
  if (!SNOWFLAKE.test(rawId)) throw new UserError('Identifiant invalide.');
  return { id: rawId, user: null };
}

/** Le membre est-il banni du serveur ? (nécessite la permission « Bannir des membres ») */
async function isBanned(guild, userId) {
  try {
    await guild.bans.fetch(userId);
    return true;
  } catch (error) {
    if (error.code === 10026) return false; // Unknown Ban
    throw error;
  }
}

module.exports = { auditReason, resolveTarget, isBanned };
