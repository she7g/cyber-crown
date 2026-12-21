const pool = require('../pool');

// The Discord roles each Roblox rank gives, taken from the clan's ranks (see /rank edit).
async function listBindings(clanId) {
  const { rows } = await pool.query(
    `SELECT r.roblox_rank, rr.role_id
     FROM rank_roles rr
     JOIN clan_ranks r ON r.id = rr.rank_id
     WHERE r.clan_id = $1 AND r.roblox_rank IS NOT NULL
     ORDER BY r.roblox_rank, rr.role_id`,
    [clanId],
  );

  return rows.map((row) => ({ robloxRank: row.roblox_rank, roleId: row.role_id }));
}

module.exports = { listBindings };
