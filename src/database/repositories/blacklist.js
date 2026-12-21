const pool = require('../pool');
const networksRepo = require('./networks');

function toEntry(row) {
  return {
    robloxUserId: row.roblox_user_id,
    robloxUsername: row.roblox_username,
    reason: row.reason,
    displayReason: row.display_reason,
    addedBy: row.added_by,
    createdAt: row.created_at,
  };
}

// The clans whose blacklist counts for this clan: itself, plus the clans it shares the blacklist with in a network.
function visibleClanIds(clanId) {
  return networksRepo.linkedClanIds(clanId, 'blacklist');
}

// Returns true when the account was added, false when it was already blacklisted.
async function add({ clanId, robloxUserId, robloxUsername, reason, displayReason, addedBy }) {
  const result = await pool.query(
    `INSERT INTO blacklist_entries (clan_id, roblox_user_id, roblox_username, reason, display_reason, added_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [clanId, robloxUserId, robloxUsername, reason, displayReason, addedBy],
  );

  return result.rowCount > 0;
}

// Returns true when the account was blacklisted and is now removed. Only the clan's own entries can be removed.
async function remove(clanId, robloxUserId) {
  const result = await pool.query('DELETE FROM blacklist_entries WHERE clan_id = $1 AND roblox_user_id = $2', [clanId, robloxUserId]);
  return result.rowCount > 0;
}

// The entry that blacklists the account for this clan, from the clan itself or from a clan it shares the blacklist
// with. The clan's own entry comes first.
async function get(clanId, robloxUserId) {
  const clanIds = await visibleClanIds(clanId);

  const { rows } = await pool.query(
    `SELECT * FROM blacklist_entries
     WHERE clan_id = ANY($1::uuid[]) AND roblox_user_id = $2
     ORDER BY (clan_id = $3::uuid) DESC
     LIMIT 1`,
    [clanIds, robloxUserId, clanId],
  );

  return rows[0] ? toEntry(rows[0]) : null;
}

async function isBlacklisted(clanId, robloxUserId) {
  const clanIds = await visibleClanIds(clanId);

  const { rowCount } = await pool.query(
    'SELECT 1 FROM blacklist_entries WHERE clan_id = ANY($1::uuid[]) AND roblox_user_id = $2 LIMIT 1',
    [clanIds, robloxUserId],
  );

  return rowCount > 0;
}

// Every Roblox user ID that is blacklisted for this clan, as strings (node-postgres returns BIGINT as strings).
async function listIds(clanId) {
  const clanIds = await visibleClanIds(clanId);

  const { rows } = await pool.query(
    'SELECT DISTINCT roblox_user_id FROM blacklist_entries WHERE clan_id = ANY($1::uuid[])',
    [clanIds],
  );

  return new Set(rows.map((row) => String(row.roblox_user_id)));
}

// The clan's own entries, most recent first.
async function list(clanId, limit) {
  const { rows } = await pool.query(
    'SELECT * FROM blacklist_entries WHERE clan_id = $1 ORDER BY created_at DESC LIMIT $2',
    [clanId, limit],
  );

  return rows.map(toEntry);
}

async function count(clanId) {
  const { rows } = await pool.query('SELECT COUNT(*) AS total FROM blacklist_entries WHERE clan_id = $1', [clanId]);
  return Number(rows[0].total);
}

module.exports = { add, remove, get, isBlacklisted, listIds, list, count };
