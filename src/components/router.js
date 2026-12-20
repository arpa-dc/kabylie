'use strict';

const { UserError } = require('../utils/errors');
const { assertNotBlacklisted } = require('../utils/permissions');

const domains = new Map();

/**
 * Enregistre les gestionnaires de composants d'un domaine (premier segment du customId).
 * Chaque système fournit : { domain, button?, select?, modal?, blacklistable? }
 * Les gestionnaires reçoivent (interaction, parts, client).
 */
function register(domain, handlers) {
  if (domains.has(domain)) throw new Error(`Domaine de composants déjà enregistré : ${domain}`);
  domains.set(domain, handlers);
}

function kindOf(interaction) {
  if (interaction.isButton()) return 'button';
  if (interaction.isAnySelectMenu()) return 'select';
  if (interaction.isModalSubmit()) return 'modal';
  return null;
}

async function dispatch(interaction, client) {
  const [domain, ...parts] = interaction.customId.split(':');
  const handlers = domains.get(domain);
  const kind = kindOf(interaction);
  const handler = handlers && kind ? handlers[kind] : null;

  if (typeof handler !== 'function') {
    throw new UserError("Ce composant n'est plus actif.");
  }
  if (handlers.blacklistable) await assertNotBlacklisted(interaction);

  await handler(interaction, parts, client);
}

module.exports = { register, dispatch };
