const pool = require('../pool');

const UNIQUE_VIOLATION = '23505';

class DuplicateMedalError extends Error {
  constructor() {
    super('A medal with that name already exists.');
    this.name = 'DuplicateMedalError';
  }
}

// Note: node-postgres returns BIGINT and COUNT values as strings.
function toMedal(row) {
  return {
    id: row.id,
    clanId: row.clan_id,
    name: row.name,
    description: row.description,
    emoji: row.emoji,
    createdBy: row.created_by,
    createdAt: row.created_at,
    awardCount: Number(row.award_count),
    roleIds: row.role_ids ?? [],
  };
}

// The Discord roles a medal gives, as an array. Used as a column of the queries below.
const ROLE_IDS_OF_MEDAL = `COALESCE((SELECT array_agg(r.role_id ORDER BY r.role_id) FROM medal_roles r WHERE r.medal_id = m.id), '{}')`;

const MEDAL_SELECT = `
  SELECT m.*, COUNT(a.id) FILTER (WHERE a.revoked_at IS NULL) AS award_count, ${ROLE_IDS_OF_MEDAL} AS role_ids
  FROM medals m
  LEFT JOIN medal_awards a ON a.medal_id = m.id`;

// The clan's medals by name, each with how many players hold it now and the roles it gives.
async function listMedals(clanId) {
  const { rows } = await pool.query(`${MEDAL_SELECT} WHERE m.clan_id = $1 GROUP BY m.id ORDER BY lower(m.name)`, [clanId]);
  return rows.map(toMedal);
}

async function getMedal(clanId, medalId) {
  const { rows } = await pool.query(`${MEDAL_SELECT} WHERE m.clan_id = $1 AND m.id = $2 GROUP BY m.id`, [clanId, medalId]);
  return rows[0] ? toMedal(rows[0]) : null;
}

// The medal and its roles are created together or not at all.
async function createMedal(clanId, { name, description, emoji, createdBy, roleIds = [] }) {
  const client = await pool.connect();
  let medalId;

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'INSERT INTO medals (clan_id, name, description, emoji, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [clanId, name, description, emoji, createdBy],
    );

    medalId = rows[0].id;

    if (roleIds.length > 0) {
      await client.query('INSERT INTO medal_roles (medal_id, role_id) SELECT $1, unnest($2::text[])', [medalId, roleIds]);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');

    if (error.code === UNIQUE_VIOLATION) throw new DuplicateMedalError();

    throw error;
  } finally {
    client.release();
  }

  return getMedal(clanId, medalId);
}

// Fields left undefined keep their value. A null description or emoji removes it. addRoleIds are added to the roles the
// medal gives and removeRoleIds are taken out. Returns null when the medal does not exist.
async function updateMedal(clanId, medalId, { name, description, emoji, addRoleIds = [], removeRoleIds = [] }) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE medals SET
         name = COALESCE($3::text, name),
         description = CASE WHEN $4::boolean THEN $5::text ELSE description END,
         emoji = CASE WHEN $6::boolean THEN $7::text ELSE emoji END
       WHERE clan_id = $1 AND id = $2`,
      [clanId, medalId, name ?? null, description !== undefined, description ?? null, emoji !== undefined, emoji ?? null],
    );

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    if (addRoleIds.length > 0) {
      await client.query('INSERT INTO medal_roles (medal_id, role_id) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [
        medalId,
        addRoleIds,
      ]);
    }

    if (removeRoleIds.length > 0) {
      await client.query('DELETE FROM medal_roles WHERE medal_id = $1 AND role_id = ANY($2::text[])', [medalId, removeRoleIds]);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');

    if (error.code === UNIQUE_VIOLATION) throw new DuplicateMedalError();

    throw error;
  } finally {
    client.release();
  }

  return getMedal(clanId, medalId);
}

// Returns true when the medal existed. Its awards and roles go with it.
async function deleteMedal(clanId, medalId) {
  const result = await pool.query('DELETE FROM medals WHERE clan_id = $1 AND id = $2', [clanId, medalId]);
  return result.rowCount > 0;
}

// Returns true when the medal was given, false when the player already holds it.
async function award({ clanId, medalId, robloxUserId, robloxUsername, awardedBy, reason }) {
  const result = await pool.query(
    `INSERT INTO medal_awards (medal_id, clan_id, roblox_user_id, roblox_username, awarded_by, reason)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [medalId, clanId, robloxUserId, robloxUsername, awardedBy, reason],
  );

  return result.rowCount > 0;
}

// Returns true when the player held the medal and no longer does.
async function revoke({ clanId, medalId, robloxUserId, revokedBy }) {
  const result = await pool.query(
    `UPDATE medal_awards SET revoked_at = now(), revoked_by = $4
     WHERE clan_id = $1 AND medal_id = $2 AND roblox_user_id = $3 AND revoked_at IS NULL`,
    [clanId, medalId, robloxUserId, revokedBy],
  );

  return result.rowCount > 0;
}

// The medals a player holds now, newest first, with the roles each one gives.
async function listForPlayer(clanId, robloxUserId) {
  const { rows } = await pool.query(
    `SELECT a.awarded_by, a.reason, a.awarded_at, m.id AS medal_id, m.name, m.emoji, m.description, ${ROLE_IDS_OF_MEDAL} AS role_ids
     FROM medal_awards a
     JOIN medals m ON m.id = a.medal_id
     WHERE a.clan_id = $1 AND a.roblox_user_id = $2 AND a.revoked_at IS NULL
     ORDER BY a.awarded_at DESC`,
    [clanId, robloxUserId],
  );

  return rows.map((row) => ({
    medalId: row.medal_id,
    name: row.name,
    emoji: row.emoji,
    description: row.description,
    roleIds: row.role_ids ?? [],
    awardedBy: row.awarded_by,
    reason: row.reason,
    awardedAt: row.awarded_at,
  }));
}

// The Discord roles given by the medals a player holds now. A role that two medals give counts once.
async function listActiveRoleIds(clanId, robloxUserId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT r.role_id
     FROM medal_awards a
     JOIN medal_roles r ON r.medal_id = a.medal_id
     WHERE a.clan_id = $1 AND a.roblox_user_id = $2 AND a.revoked_at IS NULL`,
    [clanId, robloxUserId],
  );

  return rows.map((row) => row.role_id);
}

// The same for every player of the clan at once, for the bulk update: a Map of Roblox user ID (as text) to role IDs.
async function listActiveRoleIdsByPlayer(clanId) {
  const { rows } = await pool.query(
    `SELECT a.roblox_user_id, array_agg(DISTINCT r.role_id) AS role_ids
     FROM medal_awards a
     JOIN medal_roles r ON r.medal_id = a.medal_id
     WHERE a.clan_id = $1 AND a.revoked_at IS NULL
     GROUP BY a.roblox_user_id`,
    [clanId],
  );

  return new Map(rows.map((row) => [String(row.roblox_user_id), row.role_ids]));
}

module.exports = {
  DuplicateMedalError,
  listMedals,
  getMedal,
  createMedal,
  updateMedal,
  deleteMedal,
  award,
  revoke,
  listForPlayer,
  listActiveRoleIds,
  listActiveRoleIdsByPlayer,
};
