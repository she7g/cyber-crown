const pool = require('../pool');

function toEntry(row) {
  return {
    id: row.id,
    clanId: row.clan_id,
    actorId: row.actor_discord_id,
    action: row.action,
    target: row.target,
    details: row.details,
    destructive: row.destructive,
    createdAt: row.created_at,
  };
}

async function insert({ clanId, actorDiscordId, action, target, details, destructive }) {
  const { rows } = await pool.query(
    `INSERT INTO moderation_log (clan_id, actor_discord_id, action, target, details, destructive)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [clanId, actorDiscordId, action, target, details, destructive],
  );

  return toEntry(rows[0]);
}

// How many destructive actions the person did in the clan since a moment.
async function countDestructiveSince(clanId, actorDiscordId, since) {
  const { rows } = await pool.query(
    `SELECT COUNT(*) AS total FROM moderation_log
     WHERE clan_id = $1 AND actor_discord_id = $2 AND destructive AND created_at >= $3`,
    [clanId, actorDiscordId, since],
  );

  return Number(rows[0].total);
}

// The most recent entries first, optionally only those of one person.
async function list(clanId, { actorId = null, limit = 15 } = {}) {
  const { rows } = await pool.query(
    `SELECT * FROM moderation_log
     WHERE clan_id = $1 AND ($2::text IS NULL OR actor_discord_id = $2)
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [clanId, actorId, limit],
  );

  return rows.map(toEntry);
}

module.exports = { insert, countDestructiveSince, list };
