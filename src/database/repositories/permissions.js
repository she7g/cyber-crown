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

// Replaces everything granted for one permission with the given roles and users.
async function replaceGrants(clanId, permission, { roleIds, userIds }) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM permission_grants WHERE clan_id = $1 AND permission = $2', [clanId, permission]);

    const types = [...roleIds.map(() => 'role'), ...userIds.map(() => 'user')];
    const ids = [...roleIds, ...userIds];

    if (ids.length > 0) {
      await client.query(
        `INSERT INTO permission_grants (clan_id, permission, subject_type, subject_id)
         SELECT $1, $2, t.subject_type, t.subject_id
         FROM unnest($3::text[], $4::text[]) AS t(subject_type, subject_id)`,
        [clanId, permission, types, ids],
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

async function clearGrants(clanId, permission) {
  await pool.query('DELETE FROM permission_grants WHERE clan_id = $1 AND permission = $2', [clanId, permission]);
}

module.exports = { listGrants, getGrantsFor, replaceGrants, clearGrants };
