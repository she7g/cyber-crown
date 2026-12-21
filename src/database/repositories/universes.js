const pool = require('../pool');

// Note: node-postgres returns BIGINT columns as strings.
async function listUniverses(clanId) {
  const { rows } = await pool.query(
    'SELECT universe_id, name FROM clan_universes WHERE clan_id = $1 ORDER BY universe_id',
    [clanId],
  );

  return rows.map((row) => ({ universeId: row.universe_id, name: row.name }));
}

// Returns true when the game was added, false when it was already linked.
async function addUniverse(clanId, universeId, name) {
  const result = await pool.query(
    'INSERT INTO clan_universes (clan_id, universe_id, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
    [clanId, universeId, name],
  );

  return result.rowCount > 0;
}

// Returns true when the game was linked and is now removed.
async function removeUniverse(clanId, universeId) {
  const result = await pool.query('DELETE FROM clan_universes WHERE clan_id = $1 AND universe_id = $2', [clanId, universeId]);
  return result.rowCount > 0;
}

module.exports = { listUniverses, addUniverse, removeUniverse };
