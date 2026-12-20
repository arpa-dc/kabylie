'use strict';

const db = require('../connection');

async function create({ guildId, channelId, hostId, prize, description, winnerCount, endsAt }) {
  const { rows } = await db.query(
    `INSERT INTO giveaways (guild_id, channel_id, host_id, prize, description, winner_count, ends_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [guildId, channelId, hostId, prize, description ?? null, winnerCount, endsAt],
  );
  return rows[0];
}

async function setMessage(id, messageId) {
  await db.query('UPDATE giveaways SET message_id = $2 WHERE id = $1', [id, messageId]);
}

async function remove(id) {
  await db.query('DELETE FROM giveaways WHERE id = $1', [id]);
}

async function get(id, guildId) {
  const { rows } = await db.query('SELECT * FROM giveaways WHERE id = $1 AND guild_id = $2', [id, guildId]);
  return rows[0] ?? null;
}

async function getById(id) {
  const { rows } = await db.query('SELECT * FROM giveaways WHERE id = $1', [id]);
  return rows[0] ?? null;
}

async function listByStatus(guildId, status, limit = 25) {
  const { rows } = await db.query(
    `SELECT g.*, (SELECT COUNT(*)::int FROM giveaway_entries e WHERE e.giveaway_id = g.id) AS entries
       FROM giveaways g
      WHERE g.guild_id = $1 AND g.status = $2
      ORDER BY g.created_at DESC
      LIMIT $3`,
    [guildId, status, limit],
  );
  return rows;
}

/** Inscription : retourne true si l'inscription est nouvelle, false si le membre participait déjà. */
async function addEntry(giveawayId, userId) {
  const { rowCount } = await db.query(
    'INSERT INTO giveaway_entries (giveaway_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [giveawayId, userId],
  );
  return rowCount > 0;
}

async function removeEntry(giveawayId, userId) {
  const { rowCount } = await db.query('DELETE FROM giveaway_entries WHERE giveaway_id = $1 AND user_id = $2', [giveawayId, userId]);
  return rowCount > 0;
}

async function countEntries(giveawayId) {
  const { rows } = await db.query('SELECT COUNT(*)::int AS total FROM giveaway_entries WHERE giveaway_id = $1', [giveawayId]);
  return rows[0].total;
}

async function entries(giveawayId) {
  const { rows } = await db.query('SELECT user_id FROM giveaway_entries WHERE giveaway_id = $1', [giveawayId]);
  return rows.map((row) => row.user_id);
}

/** Passage atomique active -> terminée : un seul appelant obtient la ligne, même en cas de concurrence. */
async function claimEnd(id) {
  const { rows } = await db.query(
    `UPDATE giveaways SET status = 'ended', ended_at = NOW()
      WHERE id = $1 AND status = 'active'
      RETURNING *`,
    [id],
  );
  return rows[0] ?? null;
}

async function claimCancel(id) {
  const { rows } = await db.query(
    `UPDATE giveaways SET status = 'cancelled', ended_at = NOW()
      WHERE id = $1 AND status = 'active'
      RETURNING *`,
    [id],
  );
  return rows[0] ?? null;
}

async function setWinners(id, winners) {
  await db.query('UPDATE giveaways SET winners = $2::text[] WHERE id = $1', [id, winners]);
}

async function markAnnounced(id) {
  await db.query('UPDATE giveaways SET announced = TRUE WHERE id = $1', [id]);
}

async function dueIds() {
  const { rows } = await db.query("SELECT id FROM giveaways WHERE status = 'active' AND ends_at <= NOW() ORDER BY ends_at");
  return rows.map((row) => row.id);
}

/** Giveaways terminés dont l'annonce n'a pas abouti (arrêt du bot en plein tirage). */
async function pendingAnnouncements() {
  const { rows } = await db.query(
    `SELECT * FROM giveaways
      WHERE status = 'ended' AND announced = FALSE AND ended_at < NOW() - INTERVAL '20 seconds'`,
  );
  return rows;
}

module.exports = {
  create, setMessage, remove, get, getById, listByStatus, addEntry, removeEntry, countEntries, entries,
  claimEnd, claimCancel, setWinners, markAnnounced, dueIds, pendingAnnouncements,
};
