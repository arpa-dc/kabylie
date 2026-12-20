'use strict';

require('dotenv').config();

const SNOWFLAKE = /^\d{17,20}$/;
const errors = [];

function read(name, { required = true, snowflake = false } = {}) {
  const raw = (process.env[name] ?? '').trim();
  if (!raw) {
    if (required) errors.push(`${name} est manquante`);
    return undefined;
  }
  if (snowflake && !SNOWFLAKE.test(raw)) {
    errors.push(`${name} doit être un identifiant Discord valide (17 à 20 chiffres)`);
  }
  return raw;
}

// Le script d'enregistrement des commandes n'a pas besoin de la base de données.
const dbRequired = process.env.DEPLOY_COMMANDS_ONLY !== '1';

const DISCORD_TOKEN = read('DISCORD_TOKEN');
const CLIENT_ID = read('CLIENT_ID', { snowflake: true });
const GUILD_ID = read('GUILD_ID', { snowflake: true });
const DATABASE_URL = read('DATABASE_URL', { required: dbRequired });
const CRON_SECRET = read('CRON_SECRET', { required: false });
const LOG_LEVEL = (read('LOG_LEVEL', { required: false }) || 'info').toLowerCase();

const PORT = Number(read('PORT', { required: false }) || 3000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  errors.push('PORT doit être un entier compris entre 1 et 65535');
}

if (CRON_SECRET && CRON_SECRET.length < 16) {
  errors.push('CRON_SECRET doit contenir au moins 16 caractères');
}

let DATABASE_SSL = false;
if (DATABASE_URL) {
  const explicit = (process.env.DATABASE_SSL ?? '').trim().toLowerCase();
  if (explicit === 'true' || explicit === 'false') {
    DATABASE_SSL = explicit === 'true';
  } else {
    try {
      DATABASE_SSL = new URL(DATABASE_URL).hostname.endsWith('.render.com');
    } catch {
      errors.push('DATABASE_URL est invalide');
    }
  }
}

if (errors.length > 0) {
  console.error('Configuration invalide :');
  for (const message of errors) console.error(` - ${message}`);
  console.error('Consultez le fichier .env.example.');
  process.exit(1);
}

module.exports = Object.freeze({
  DISCORD_TOKEN,
  CLIENT_ID,
  GUILD_ID,
  DATABASE_URL,
  DATABASE_SSL,
  PORT,
  CRON_SECRET,
  LOG_LEVEL,
});
