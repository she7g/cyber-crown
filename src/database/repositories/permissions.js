const pool = require('../pool');

function toGrant(row) {
  return { permission: row.permission, subjectType: row.subject_type, subjectId: row.subject_id };
}

async function listGrants(clanId) {
  const { rows } = await pool.query(
    'SELECT * FROM permission_grants WHERE clan_id = $1 ORDER BY permission, subject_type, subject_id',
    [clanId],
  );

  return rows.map(toGrant);
}

// Grants for any of the given permissions.
async function getGrantsFor(clanId, permissions) {
  const { rows } = await pool.query(
    'SELECT * FROM permission_grants WHERE clan_id = $1 AND permission = ANY($2::text[])',
    [clanId, permissions],
  );

  return rows.map(toGrant);
}

// Replaces the grants of some subject types of one permission with the given ones, all or nothing.
// subjects = [{ type: 'role' | 'user' | 'rank', id }].
async function replaceOfTypes(clanId, permission, types, subjects) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM permission_grants WHERE clan_id = $1 AND permission = $2 AND subject_type = ANY($3::text[])', [
      clanId,
      permission,
      types,
    ]);

    if (subjects.length > 0) {
      await client.query(
        `INSERT INTO permission_grants (clan_id, permission, subject_type, subject_id)
         SELECT $1, $2, t.subject_type, t.subject_id
         FROM unnest($3::text[], $4::text[]) AS t(subject_type, subject_id)`,
        [clanId, permission, subjects.map((subject) => subject.type), subjects.map((subject) => subject.id)],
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

// Replaces the roles and members granted a permission. The clan ranks granted it stay.
function replaceGrants(clanId, permission, { roleIds, userIds }) {
  return replaceOfTypes(clanId, permission, ['role', 'user'], [
    ...roleIds.map((id) => ({ type: 'role', id })),
    ...userIds.map((id) => ({ type: 'user', id })),
  ]);
}

// Replaces the clan ranks granted a permission. The roles and members granted it stay.
function replaceRankGrants(clanId, permission, rankIds) {
  return replaceOfTypes(clanId, permission, ['rank'], rankIds.map((id) => ({ type: 'rank', id })));
}

async function clearGrants(clanId, permission) {
  await pool.query('DELETE FROM permission_grants WHERE clan_id = $1 AND permission = $2', [clanId, permission]);
}

module.exports = { listGrants, getGrantsFor, replaceGrants, replaceRankGrants, clearGrants };
