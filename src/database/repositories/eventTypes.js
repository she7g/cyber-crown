const pool = require('../pool');

const UNIQUE_VIOLATION = '23505';

class DuplicateEventTypeError extends Error {
  constructor() {
    super('An event type with that name already exists.');
    this.name = 'DuplicateEventTypeError';
  }
}

function toType(row) {
  return {
    id: row.id,
    clanId: row.clan_id,
    name: row.name,
    description: row.description,
    defaultLengthMinutes: row.default_length_minutes,
    points: row.points,
  };
}

async function listTypes(clanId) {
  const { rows } = await pool.query('SELECT * FROM event_types WHERE clan_id = $1 ORDER BY lower(name)', [clanId]);
  return rows.map(toType);
}

async function getType(clanId, typeId) {
  const { rows } = await pool.query('SELECT * FROM event_types WHERE clan_id = $1 AND id = $2', [clanId, typeId]);
  return rows[0] ? toType(rows[0]) : null;
}

async function createType(clanId, { name, description, defaultLengthMinutes, points }) {
  try {
    const { rows } = await pool.query(
      `INSERT INTO event_types (clan_id, name, description, default_length_minutes, points)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [clanId, name, description, defaultLengthMinutes, points],
    );

    return toType(rows[0]);
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION) throw new DuplicateEventTypeError();
    throw error;
  }
}

// Fields left undefined keep their value. A null description removes it.
async function updateType(clanId, typeId, { name, description, defaultLengthMinutes, points }) {
  try {
    const { rows } = await pool.query(
      `UPDATE event_types SET
         name = COALESCE($3::text, name),
         description = CASE WHEN $4::boolean THEN $5::text ELSE description END,
         default_length_minutes = COALESCE($6::int, default_length_minutes),
         points = COALESCE($7::int, points)
       WHERE clan_id = $1 AND id = $2
       RETURNING *`,
      [clanId, typeId, name ?? null, description !== undefined, description ?? null, defaultLengthMinutes ?? null, points ?? null],
    );

    return rows[0] ? toType(rows[0]) : null;
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION) throw new DuplicateEventTypeError();
    throw error;
  }
}

// Returns true when the type existed. Its events go with it.
async function deleteType(clanId, typeId) {
  const result = await pool.query('DELETE FROM event_types WHERE clan_id = $1 AND id = $2', [clanId, typeId]);
  return result.rowCount > 0;
}

// Who can host each type of the clan: [{ eventTypeId, subjectType, subjectId }].
async function listHostGrants(clanId) {
  const { rows } = await pool.query(
    `SELECT h.event_type_id, h.subject_type, h.subject_id
     FROM event_type_hosts h
     JOIN event_types t ON t.id = h.event_type_id
     WHERE t.clan_id = $1`,
    [clanId],
  );

  return rows.map((row) => ({ eventTypeId: row.event_type_id, subjectType: row.subject_type, subjectId: row.subject_id }));
}

// Replaces everyone who can host the type with the given roles and users.
async function replaceHosts(typeId, { roleIds, userIds }) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM event_type_hosts WHERE event_type_id = $1', [typeId]);

    const types = [...roleIds.map(() => 'role'), ...userIds.map(() => 'user')];
    const ids = [...roleIds, ...userIds];

    if (ids.length > 0) {
      await client.query(
        `INSERT INTO event_type_hosts (event_type_id, subject_type, subject_id)
         SELECT $1, t.subject_type, t.subject_id
         FROM unnest($2::text[], $3::text[]) AS t(subject_type, subject_id)`,
        [typeId, types, ids],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { DuplicateEventTypeError, listTypes, getType, createType, updateType, deleteType, listHostGrants, replaceHosts };
