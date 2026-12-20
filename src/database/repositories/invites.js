'use strict';

const db = require('../connection');

/** Enregistre l'état d'une invitation. Le nombre d'utilisations ne peut qu'augmenter. */
async function upsertCode({ guildId, code, inviterId, uses }) {
  await db.query(
    `INSERT INTO invite_codes (guild_id, code, inviter_id, uses)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (guild_id, code) DO UPDATE
       SET inviter_id = COALESCE(EXCLUDED.inviter_id, invite_codes.inviter_id),
           uses = GREATEST(invite_codes.uses, EXCLUDED.uses),
           updated_at = NOW()`,
    [guildId, code, inviterId ?? null, uses],
  );
}

/** Enregistre une arrivée. Une éventuelle arrivée précédente restée ouverte (départ manqué) est refermée. */
async function addJoin({ guildId, memberId, inviterId, code }) {
  await db.query(
    'UPDATE invite_joins SET left_at = NOW() WHERE guild_id = $1 AND member_id = $2 AND left_at IS NULL',
    [guildId, memberId],
  );
  await db.query(
    'INSERT INTO invite_joins (guild_id, member_id, inviter_id, code) VALUES ($1, $2, $3, $4)',
    [guildId, memberId, inviterId ?? null, code ?? null],
  );
}

async function markLeft(guildId, memberId) {
  await db.query(
    'UPDATE invite_joins SET left_at = NOW() WHERE guild_id = $1 AND member_id = $2 AND left_at IS NULL',
    [guildId, memberId],
  );
}

/** Total depuis toujours (somme des utilisations de ses invitations) et membres rattachés non partis. */
async function summary(guildId, inviterId) {
  const [totals, open] = await Promise.all([
    db.query('SELECT COALESCE(SUM(uses), 0)::int AS total FROM invite_codes WHERE guild_id = $1 AND inviter_id = $2', [guildId, inviterId]),
    db.query('SELECT DISTINCT member_id FROM invite_joins WHERE guild_id = $1 AND inviter_id = $2 AND left_at IS NULL', [guildId, inviterId]),
  ]);
  return { total: totals.rows[0].total, openMemberIds: open.rows.map((row) => row.member_id) };
}

module.exports = { upsertCode, addJoin, markLeft, summary };
