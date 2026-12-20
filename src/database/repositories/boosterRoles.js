'use strict';

const db = require('../connection');

async function get(guildId, userId) {
  const { rows } = await db.query('SELECT * FROM booster_roles WHERE guild_id = $1 AND user_id = $2', [guildId, userId]);
  return rows[0] ?? null;
}

/** Retourne la ligne créée, ou null si le membre (ou le rôle) est déjà enregistré. */
async function insert({ guildId, userId, roleId, name, color }) {
  const { rows } = await db.query(
    `INSERT INTO booster_roles (guild_id, user_id, role_id, name, color)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [guildId, userId, roleId, name, color],
  );
  return rows[0] ?? null;
}

async function remove(guildId, userId) {
  const { rows } = await db.query('DELETE FROM booster_roles WHERE guild_id = $1 AND user_id = $2 RETURNING *', [guildId, userId]);
  return rows[0] ?? null;
}

async function list(guildId) {
  const { rows } = await db.query('SELECT * FROM booster_roles WHERE guild_id = $1', [guildId]);
  return rows;
}

module.exports = { get, insert, remove, list };
