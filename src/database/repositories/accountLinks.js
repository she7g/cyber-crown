const pool = require('../pool');

const UNIQUE_VIOLATION = '23505';

// Thrown when a link would break the one-to-one rule. "reason" is "discord" or "roblox".
class LinkConflictError extends Error {
  constructor(reason) {
    super(`Link conflict: ${reason} account is already linked.`);
    this.name = 'LinkConflictError';
    this.reason = reason;
  }
}

// Note: node-postgres returns BIGINT columns as strings.
function toLink(row) {
  if (!row) return null;

  return {
    discordId: row.discord_id,
    robloxUserId: row.roblox_user_id,
    robloxUsername: row.roblox_username,
    linkedAt: row.linked_at,
  };
}

function toVerification(row) {
  if (!row) return null;

  return {
    discordId: row.discord_id,
    robloxUserId: row.roblox_user_id,
    robloxUsername: row.roblox_username,
    code: row.code,
    expiresAt: row.expires_at,
  };
}

async function getLinkByDiscordId(discordId) {
  const { rows } = await pool.query('SELECT * FROM account_links WHERE discord_id = $1', [discordId]);
  return toLink(rows[0]);
}

async function getLinkByRobloxUserId(robloxUserId) {
  const { rows } = await pool.query('SELECT * FROM account_links WHERE roblox_user_id = $1', [robloxUserId]);
  return toLink(rows[0]);
}

async function createLink({ discordId, robloxUserId, robloxUsername }) {
  try {
    const { rows } = await pool.query(
      `INSERT INTO account_links (discord_id, roblox_user_id, roblox_username)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [discordId, robloxUserId, robloxUsername],
    );

    return toLink(rows[0]);
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION) {
      throw new LinkConflictError(error.constraint === 'account_links_pkey' ? 'discord' : 'roblox');
    }
    throw error;
  }
}

// Returns a Map of Discord ID to link for every given ID that is linked.
async function getLinksByDiscordIds(discordIds) {
  if (discordIds.length === 0) return new Map();

  const { rows } = await pool.query('SELECT * FROM account_links WHERE discord_id = ANY($1::text[])', [discordIds]);

  return new Map(rows.map((row) => [row.discord_id, toLink(row)]));
}

// Returns true when a link existed and was removed.
async function removeLink(discordId) {
  const result = await pool.query('DELETE FROM account_links WHERE discord_id = $1', [discordId]);
  return result.rowCount > 0;
}

// Starting a new verification replaces any previous pending one for the same Discord account.
async function saveVerification({ discordId, robloxUserId, robloxUsername, code, expiresAt }) {
  await pool.query(
    `INSERT INTO link_verifications (discord_id, roblox_user_id, roblox_username, code, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (discord_id) DO UPDATE SET
       roblox_user_id = EXCLUDED.roblox_user_id,
       roblox_username = EXCLUDED.roblox_username,
       code = EXCLUDED.code,
       expires_at = EXCLUDED.expires_at,
       created_at = now()`,
    [discordId, robloxUserId, robloxUsername, code, expiresAt],
  );
}

async function getVerification(discordId) {
  const { rows } = await pool.query('SELECT * FROM link_verifications WHERE discord_id = $1', [discordId]);
  return toVerification(rows[0]);
}

async function deleteVerification(discordId) {
  await pool.query('DELETE FROM link_verifications WHERE discord_id = $1', [discordId]);
}

module.exports = {
  LinkConflictError,
  getLinkByDiscordId,
  getLinkByRobloxUserId,
  getLinksByDiscordIds,
  createLink,
  removeLink,
  saveVerification,
  getVerification,
  deleteVerification,
};
