const pool = require('../pool');

const UNIQUE_VIOLATION = '23505';

// "reason" is "name" or "robloxRank".
class DuplicateRankError extends Error {
  constructor(reason) {
    super(`Duplicate rank: ${reason}`);
    this.name = 'DuplicateRankError';
    this.reason = reason;
  }
}

function mapError(error) {
  if (error.code === UNIQUE_VIOLATION) {
    return new DuplicateRankError(error.constraint === 'clan_ranks_name_key' ? 'name' : 'robloxRank');
  }
  return error;
}

function toRank(row) {
  return {
    id: row.id,
    clanId: row.clan_id,
    name: row.name,
    position: row.position,
    robloxRank: row.roblox_rank,
    xp: row.xp,
    prefix: row.prefix,
    autoRank: row.auto_rank,
    roleIds: row.role_ids,
  };
}

const RANK_SELECT = `
  SELECT r.*, COALESCE(array_agg(rr.role_id ORDER BY rr.role_id) FILTER (WHERE rr.role_id IS NOT NULL), '{}') AS role_ids
  FROM clan_ranks r
  LEFT JOIN rank_roles rr ON rr.rank_id = r.id`;

// Ranks in order, from the lowest to the highest.
async function listRanks(clanId) {
  const { rows } = await pool.query(`${RANK_SELECT} WHERE r.clan_id = $1 GROUP BY r.id ORDER BY r.position, r.name`, [clanId]);
  return rows.map(toRank);
}

async function getRank(clanId, rankId) {
  const { rows } = await pool.query(`${RANK_SELECT} WHERE r.clan_id = $1 AND r.id = $2 GROUP BY r.id`, [clanId, rankId]);
  return rows[0] ? toRank(rows[0]) : null;
}

// The new rank goes to the end of the order (the highest position).
async function createRank(clanId, { name, robloxRank, xp, prefix, autoRank }) {
  try {
    const { rows } = await pool.query(
      `INSERT INTO clan_ranks (clan_id, name, position, roblox_rank, xp, prefix, auto_rank)
       VALUES ($1, $2, COALESCE((SELECT MAX(position) FROM clan_ranks WHERE clan_id = $1), 0) + 1, $3, $4, $5, $6)
       RETURNING id`,
      [clanId, name, robloxRank, xp, prefix, autoRank],
    );

    return await getRank(clanId, rows[0].id);
  } catch (error) {
    throw mapError(error);
  }
}

// Fields left undefined keep their value. A null prefix removes the prefix.
async function updateRank(clanId, rankId, { name, robloxRank, xp, prefix, autoRank }) {
  try {
    const result = await pool.query(
      `UPDATE clan_ranks SET
         name = COALESCE($3::text, name),
         roblox_rank = COALESCE($4::smallint, roblox_rank),
         xp = COALESCE($5::int, xp),
         prefix = CASE WHEN $6::boolean THEN $7::text ELSE prefix END,
         auto_rank = COALESCE($8::boolean, auto_rank)
       WHERE clan_id = $1 AND id = $2`,
      [clanId, rankId, name ?? null, robloxRank ?? null, xp ?? null, prefix !== undefined, prefix ?? null, autoRank ?? null],
    );

    return result.rowCount > 0 ? await getRank(clanId, rankId) : null;
  } catch (error) {
    throw mapError(error);
  }
}

// Returns true when the rank existed.
async function deleteRank(clanId, rankId) {
  const result = await pool.query('DELETE FROM clan_ranks WHERE clan_id = $1 AND id = $2', [clanId, rankId]);
  return result.rowCount > 0;
}

// Replaces the Discord roles the rank gives. Returns the updated rank, or null when it does not exist.
async function setRankRoles(clanId, rankId, roleIds) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const found = await client.query('SELECT 1 FROM clan_ranks WHERE clan_id = $1 AND id = $2', [clanId, rankId]);

    if (found.rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    await client.query('DELETE FROM rank_roles WHERE rank_id = $1', [rankId]);

    if (roleIds.length > 0) {
      await client.query('INSERT INTO rank_roles (rank_id, role_id) SELECT $1, UNNEST($2::text[])', [rankId, roleIds]);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return getRank(clanId, rankId);
}

// direction is "up" (earlier in the list) or "down" (later). Returns false when it cannot move.
async function moveRank(clanId, rankId, direction) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT id, position FROM clan_ranks WHERE clan_id = $1 ORDER BY position, name FOR UPDATE',
      [clanId],
    );

    const index = rows.findIndex((row) => row.id === rankId);
    const neighbour = index === -1 ? undefined : rows[index + (direction === 'up' ? -1 : 1)];

    if (!neighbour) {
      await client.query('ROLLBACK');
      return false;
    }

    await client.query(
      `UPDATE clan_ranks
       SET position = CASE id WHEN $1::uuid THEN $3::int WHEN $2::uuid THEN $4::int END
       WHERE id IN ($1::uuid, $2::uuid)`,
      [rankId, neighbour.id, neighbour.position, rows[index].position],
    );

    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Changes the Roblox ID of several ranks at once, all or nothing. changes = [{ rankId, robloxRank }]. The IDs are cleared
// first and set after, so ranks that shift or swap IDs never clash with each other halfway through (the ID is unique in a
// clan). Only the ID changes: the XP, prefix, roles and position of each rank stay.
async function relinkRanks(clanId, changes) {
  if (changes.length === 0) return;

  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('UPDATE clan_ranks SET roblox_rank = NULL WHERE clan_id = $1 AND id = ANY($2::uuid[])', [
      clanId,
      changes.map((change) => change.rankId),
    ]);

    for (const { rankId, robloxRank } of changes) {
      await client.query('UPDATE clan_ranks SET roblox_rank = $3 WHERE clan_id = $1 AND id = $2', [clanId, rankId, robloxRank]);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw mapError(error);
  } finally {
    client.release();
  }
}

module.exports = { DuplicateRankError, listRanks, getRank, createRank, updateRank, relinkRanks, deleteRank, setRankRoles, moveRank };
