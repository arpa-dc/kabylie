'use strict';

const db = require('../connection');

/** Configuration générale du serveur (clé/valeur JSON). */
async function get(guildId, key, fallback = null) {
  const { rows } = await db.query('SELECT value FROM guild_settings WHERE guild_id = $1 AND key = $2', [guildId, key]);
  return rows.length > 0 ? rows[0].value : fallback;
}

async function set(guildId, key, value) {
  await db.query(
    `INSERT INTO guild_settings (guild_id, key, value)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (guild_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [guildId, key, JSON.stringify(value)],
  );
}

async function remove(guildId, key) {
  await db.query('DELETE FROM guild_settings WHERE guild_id = $1 AND key = $2', [guildId, key]);
}

module.exports = { get, set, remove };
