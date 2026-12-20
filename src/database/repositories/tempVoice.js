'use strict';

const db = require('../connection');

async function insert({ channelId, guildId, ownerId }) {
  await db.query(
    'INSERT INTO temp_voice_channels (channel_id, guild_id, owner_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
    [channelId, guildId, ownerId],
  );
}

async function get(channelId) {
  const { rows } = await db.query('SELECT * FROM temp_voice_channels WHERE channel_id = $1', [channelId]);
  return rows[0] ?? null;
}

async function findByOwner(guildId, ownerId) {
  const { rows } = await db.query('SELECT * FROM temp_voice_channels WHERE guild_id = $1 AND owner_id = $2', [guildId, ownerId]);
  return rows;
}

async function list(guildId) {
  const { rows } = await db.query('SELECT * FROM temp_voice_channels WHERE guild_id = $1', [guildId]);
  return rows;
}

async function remove(channelId) {
  await db.query('DELETE FROM temp_voice_channels WHERE channel_id = $1', [channelId]);
}

async function setPanelMessage(channelId, messageId) {
  await db.query('UPDATE temp_voice_channels SET panel_message_id = $2 WHERE channel_id = $1', [channelId, messageId]);
}

async function setLocked(channelId, locked) {
  await db.query('UPDATE temp_voice_channels SET locked = $2 WHERE channel_id = $1', [channelId, locked]);
}

async function setAccess(channelId, userId, type) {
  await db.query(
    `INSERT INTO temp_voice_access (channel_id, user_id, type) VALUES ($1, $2, $3)
     ON CONFLICT (channel_id, user_id) DO UPDATE SET type = EXCLUDED.type`,
    [channelId, userId, type],
  );
}

async function getAccess(channelId, userId) {
  const { rows } = await db.query('SELECT type FROM temp_voice_access WHERE channel_id = $1 AND user_id = $2', [channelId, userId]);
  return rows[0]?.type ?? null;
}

async function removeAccess(channelId, userId) {
  await db.query('DELETE FROM temp_voice_access WHERE channel_id = $1 AND user_id = $2', [channelId, userId]);
}

async function listAccess(channelId) {
  const { rows } = await db.query('SELECT user_id, type FROM temp_voice_access WHERE channel_id = $1', [channelId]);
  return rows;
}

module.exports = {
  insert, get, findByOwner, list, remove, setPanelMessage, setLocked, setAccess, getAccess, removeAccess, listAccess,
};
