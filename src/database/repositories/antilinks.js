'use strict';

const db = require('../connection');

// Les noms de colonnes viennent de cette liste fermée, jamais de l'utilisateur.
const COLUMNS = {
  domains: 'whitelist_domains',
  channels: 'whitelist_channels',
  roles: 'whitelist_roles',
};

async function get(guildId) {
  await db.query('INSERT INTO antilinks_config (guild_id) VALUES ($1) ON CONFLICT DO NOTHING', [guildId]);
  const { rows } = await db.query('SELECT * FROM antilinks_config WHERE guild_id = $1', [guildId]);
  return rows[0];
}

async function setEnabled(guildId, enabled) {
  await get(guildId);
  await db.query('UPDATE antilinks_config SET enabled = $2, updated_at = NOW() WHERE guild_id = $1', [guildId, enabled]);
}

/** Retourne true si la valeur a été ajoutée, false si elle y figurait déjà. */
async function addToList(guildId, kind, value) {
  const column = COLUMNS[kind];
  if (!column) throw new Error(`Liste inconnue : ${kind}`);
  await get(guildId);
  const { rowCount } = await db.query(
    `UPDATE antilinks_config SET ${column} = array_append(${column}, $2), updated_at = NOW()
      WHERE guild_id = $1 AND NOT ($2 = ANY(${column}))`,
    [guildId, value],
  );
  return rowCount > 0;
}

/** Retourne true si la valeur a été retirée. */
async function removeFromList(guildId, kind, value) {
  const column = COLUMNS[kind];
  if (!column) throw new Error(`Liste inconnue : ${kind}`);
  await get(guildId);
  const { rowCount } = await db.query(
    `UPDATE antilinks_config SET ${column} = array_remove(${column}, $2), updated_at = NOW()
      WHERE guild_id = $1 AND $2 = ANY(${column})`,
    [guildId, value],
  );
  return rowCount > 0;
}

module.exports = { get, setEnabled, addToList, removeFromList };
