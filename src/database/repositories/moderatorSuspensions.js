const pool = require('../pool');

function toSuspension(row) {
  return {
    clanId: row.clan_id,
    discordId: row.discord_id,
    reason: row.reason,
    automatic: row.automatic,
    suspendedBy: row.suspended_by,
    createdAt: row.created_at,
  };
}

// Returns the suspension, or null when the person was already suspended.
async function suspend({ clanId, discordId, reason, automatic, suspendedBy }) {
  const { rows } = await pool.query(
    `INSERT INTO moderator_suspensions (clan_id, discord_id, reason, automatic, suspended_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [clanId, discordId, reason, automatic, suspendedBy],
  );

  return rows[0] ? toSuspension(rows[0]) : null;
}

// Returns true when the person was suspended and is not anymore.
async function lift(clanId, discordId) {
  const result = await pool.query('DELETE FROM moderator_suspensions WHERE clan_id = $1 AND discord_id = $2', [clanId, discordId]);
  return result.rowCount > 0;
}

async function get(clanId, discordId) {
  const { rows } = await pool.query('SELECT * FROM moderator_suspensions WHERE clan_id = $1 AND discord_id = $2', [clanId, discordId]);
  return rows[0] ? toSuspension(rows[0]) : null;
}

async function list(clanId) {
  const { rows } = await pool.query('SELECT * FROM moderator_suspensions WHERE clan_id = $1 ORDER BY created_at', [clanId]);
  return rows.map(toSuspension);
}

module.exports = { suspend, lift, get, list };
