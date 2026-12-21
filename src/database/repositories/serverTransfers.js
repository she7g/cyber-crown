const pool = require('../pool');

// Saves the code of a clan. A new code replaces the previous one.
async function save({ clanId, codeHash, expiresAt, createdBy }) {
  await pool.query(
    `INSERT INTO clan_server_transfers (clan_id, code_hash, expires_at, created_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (clan_id) DO UPDATE
       SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, created_by = EXCLUDED.created_by, created_at = now()`,
    [clanId, codeHash, expiresAt, createdBy],
  );
}

// Returns { clanId, expiresAt } for the code, or null. The caller checks the expiry.
async function findByHash(codeHash) {
  const { rows } = await pool.query('SELECT clan_id, expires_at FROM clan_server_transfers WHERE code_hash = $1', [codeHash]);

  return rows[0] ? { clanId: rows[0].clan_id, expiresAt: rows[0].expires_at } : null;
}

module.exports = { save, findByHash };
