'use strict';

const db = require('../connection');

const PANEL_COLUMNS = ['channel_id', 'message_id', 'title', 'description', 'footer', 'image_url', 'thumbnail_url', 'color'];
const CATEGORY_COLUMNS = [
  'name', 'button_label', 'button_emoji', 'button_style', 'discord_category_id', 'welcome_title',
  'welcome_message', 'close_message', 'channel_name_template', 'member_can_close', 'position',
];

// Les noms de colonnes viennent des listes fermées ci-dessus, jamais de l'utilisateur.
function buildSets(allowed, patch, firstIndex) {
  const keys = Object.keys(patch).filter((key) => allowed.includes(key) && patch[key] !== undefined);
  return { keys, sets: keys.map((key, i) => `${key} = $${i + firstIndex}`), values: keys.map((key) => patch[key]) };
}

// --- Panneaux -------------------------------------------------------------

async function createPanel({ guildId, channelId, title, description, footer, imageUrl, thumbnailUrl, color }) {
  const { rows } = await db.query(
    `INSERT INTO ticket_panels (guild_id, channel_id, title, description, footer, image_url, thumbnail_url, color)
     VALUES ($1, $2, COALESCE($3, 'Support'), COALESCE($4, 'Sélectionnez une catégorie pour ouvrir un ticket.'),
             $5, $6, $7, COALESCE($8, 16777215))
     RETURNING *`,
    [guildId, channelId, title ?? null, description ?? null, footer ?? null, imageUrl ?? null, thumbnailUrl ?? null, color ?? null],
  );
  return rows[0];
}

async function getPanel(id) {
  const { rows } = await db.query('SELECT * FROM ticket_panels WHERE id = $1', [id]);
  return rows[0] ?? null;
}

async function updatePanel(id, patch) {
  const { keys, sets, values } = buildSets(PANEL_COLUMNS, patch, 2);
  if (keys.length === 0) return getPanel(id);
  const { rows } = await db.query(
    `UPDATE ticket_panels SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, ...values],
  );
  return rows[0] ?? null;
}

async function deletePanel(id) {
  const { rowCount } = await db.query('DELETE FROM ticket_panels WHERE id = $1', [id]);
  return rowCount > 0;
}

async function listPanels(guildId) {
  const { rows } = await db.query(
    `SELECT p.*, (SELECT COUNT(*)::int FROM ticket_categories c WHERE c.panel_id = p.id) AS categories
       FROM ticket_panels p WHERE p.guild_id = $1 ORDER BY p.id`,
    [guildId],
  );
  return rows;
}

// --- Catégories -----------------------------------------------------------

async function createCategory(panelId, data) {
  const { rows } = await db.query(
    `INSERT INTO ticket_categories
       (panel_id, name, button_label, button_emoji, button_style, discord_category_id, channel_name_template, position)
     VALUES ($1, $2, $3, $4, COALESCE($5, 'secondary'), $6, COALESCE($7, 'ticket-{user}'),
             (SELECT COALESCE(MAX(position), 0) + 1 FROM ticket_categories WHERE panel_id = $1))
     RETURNING *`,
    [panelId, data.name, data.buttonLabel, data.buttonEmoji ?? null, data.buttonStyle ?? null, data.discordCategoryId ?? null, data.nameTemplate ?? null],
  );
  return rows[0];
}

async function getCategory(id) {
  const { rows } = await db.query('SELECT * FROM ticket_categories WHERE id = $1', [id]);
  return rows[0] ?? null;
}

async function listCategories(panelId) {
  const { rows } = await db.query('SELECT * FROM ticket_categories WHERE panel_id = $1 ORDER BY position, id', [panelId]);
  return rows;
}

async function listGuildCategories(guildId) {
  const { rows } = await db.query(
    `SELECT c.*, p.title AS panel_title
       FROM ticket_categories c JOIN ticket_panels p ON p.id = c.panel_id
      WHERE p.guild_id = $1 ORDER BY c.panel_id, c.position, c.id`,
    [guildId],
  );
  return rows;
}

async function countCategories(panelId) {
  const { rows } = await db.query('SELECT COUNT(*)::int AS total FROM ticket_categories WHERE panel_id = $1', [panelId]);
  return rows[0].total;
}

async function updateCategory(id, patch) {
  const { keys, sets, values } = buildSets(CATEGORY_COLUMNS, patch, 2);
  if (keys.length === 0) return getCategory(id);
  const { rows } = await db.query(`UPDATE ticket_categories SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, ...values]);
  return rows[0] ?? null;
}

async function deleteCategory(id) {
  const { rowCount } = await db.query('DELETE FROM ticket_categories WHERE id = $1', [id]);
  return rowCount > 0;
}

async function addStaffRole(id, roleId) {
  const { rows } = await db.query(
    `UPDATE ticket_categories SET staff_role_ids = array_append(staff_role_ids, $2)
      WHERE id = $1 AND NOT ($2 = ANY(staff_role_ids)) RETURNING *`,
    [id, roleId],
  );
  return rows[0] ?? null;
}

async function removeStaffRole(id, roleId) {
  const { rows } = await db.query(
    `UPDATE ticket_categories SET staff_role_ids = array_remove(staff_role_ids, $2)
      WHERE id = $1 AND $2 = ANY(staff_role_ids) RETURNING *`,
    [id, roleId],
  );
  return rows[0] ?? null;
}

// --- Tickets --------------------------------------------------------------

async function reserveId() {
  const { rows } = await db.query("SELECT nextval(pg_get_serial_sequence('tickets', 'id')) AS id");
  return Number(rows[0].id);
}

async function insertTicket({ id, guildId, channelId, ownerId, categoryId }) {
  const { rows } = await db.query(
    `INSERT INTO tickets (id, guild_id, channel_id, owner_id, category_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [id, guildId, channelId, ownerId, categoryId],
  );
  return rows[0];
}

async function getByChannel(channelId) {
  const { rows } = await db.query("SELECT * FROM tickets WHERE channel_id = $1 AND status <> 'deleted'", [channelId]);
  return rows[0] ?? null;
}

async function getOpenForOwner(guildId, ownerId, categoryId) {
  const { rows } = await db.query(
    "SELECT * FROM tickets WHERE guild_id = $1 AND owner_id = $2 AND category_id = $3 AND status = 'open'",
    [guildId, ownerId, categoryId],
  );
  return rows[0] ?? null;
}

async function close(id, closedBy) {
  const { rows } = await db.query(
    `UPDATE tickets SET status = 'closed', closed_at = NOW(), closed_by = $2
      WHERE id = $1 AND status = 'open' RETURNING *`,
    [id, closedBy],
  );
  return rows[0] ?? null;
}

async function reopen(id) {
  const { rows } = await db.query(
    `UPDATE tickets SET status = 'open', closed_at = NULL, closed_by = NULL
      WHERE id = $1 AND status = 'closed' RETURNING *`,
    [id],
  );
  return rows[0] ?? null;
}

async function markDeleted(id) {
  const { rowCount } = await db.query("UPDATE tickets SET status = 'deleted' WHERE id = $1 AND status <> 'deleted'", [id]);
  return rowCount > 0;
}

async function claim(id, userId) {
  const { rows } = await db.query('UPDATE tickets SET claimed_by = $2 WHERE id = $1 AND claimed_by IS NULL RETURNING *', [id, userId]);
  return rows[0] ?? null;
}

async function unclaim(id) {
  const { rows } = await db.query('UPDATE tickets SET claimed_by = NULL WHERE id = $1 AND claimed_by IS NOT NULL RETURNING *', [id]);
  return rows[0] ?? null;
}

async function saveTranscript(ticketId, format, content) {
  await db.query('INSERT INTO ticket_transcripts (ticket_id, format, content) VALUES ($1, $2, $3)', [ticketId, format, content]);
}

module.exports = {
  createPanel, getPanel, updatePanel, deletePanel, listPanels,
  createCategory, getCategory, listCategories, listGuildCategories, countCategories, updateCategory, deleteCategory,
  addStaffRole, removeStaffRole,
  reserveId, insertTicket, getByChannel, getOpenForOwner, close, reopen, markDeleted, claim, unclaim, saveTranscript,
};
