const pool = require('../pool');

// Everything that belongs to a clan, for the data export. Each query takes the clan ID as $1. The names are fixed here,
// never typed by a user. Accounts linked with /link are not here: they belong to the people, not to the clan.
const EXPORT_QUERIES = [
  ['ranks', 'SELECT * FROM clan_ranks WHERE clan_id = $1 ORDER BY position'],
  ['rank_roles', 'SELECT * FROM rank_roles WHERE rank_id IN (SELECT id FROM clan_ranks WHERE clan_id = $1)'],
  ['permission_grants', 'SELECT * FROM permission_grants WHERE clan_id = $1'],
  ['games', 'SELECT * FROM clan_universes WHERE clan_id = $1'],
  ['punishments', 'SELECT * FROM punishments WHERE clan_id = $1 ORDER BY id'],
  ['blacklist', 'SELECT * FROM blacklist_entries WHERE clan_id = $1'],
  ['network_memberships', 'SELECT * FROM network_members WHERE clan_id = $1'],
  ['network_invites', 'SELECT * FROM network_invites WHERE clan_id = $1'],
  ['point_batches', 'SELECT * FROM point_batches WHERE clan_id = $1 ORDER BY submitted_at'],
  ['point_entries', 'SELECT * FROM point_entries WHERE clan_id = $1 ORDER BY id'],
  ['rank_changes', 'SELECT * FROM rank_changes WHERE clan_id = $1 ORDER BY id'],
  ['medals', 'SELECT * FROM medals WHERE clan_id = $1 ORDER BY created_at'],
  ['medal_awards', 'SELECT * FROM medal_awards WHERE clan_id = $1 ORDER BY id'],
  ['medal_roles', 'SELECT * FROM medal_roles WHERE medal_id IN (SELECT id FROM medals WHERE clan_id = $1)'],
  ['event_types', 'SELECT * FROM event_types WHERE clan_id = $1 ORDER BY created_at'],
  ['event_type_hosts', 'SELECT * FROM event_type_hosts WHERE event_type_id IN (SELECT id FROM event_types WHERE clan_id = $1)'],
  ['events', 'SELECT * FROM events WHERE clan_id = $1 ORDER BY starts_at'],
  ['event_attendees', 'SELECT * FROM event_attendees WHERE event_id IN (SELECT id FROM events WHERE clan_id = $1)'],
  ['event_reminders', 'SELECT * FROM event_reminders WHERE event_id IN (SELECT id FROM events WHERE clan_id = $1)'],
  ['moderation_log', 'SELECT * FROM moderation_log WHERE clan_id = $1 ORDER BY id'],
  ['moderator_suspensions', 'SELECT * FROM moderator_suspensions WHERE clan_id = $1'],
];

// { tableName: rows } for everything above. The caller removes secrets.
async function fetchTables(clanId) {
  const tables = {};

  for (const [name, sql] of EXPORT_QUERIES) {
    const { rows } = await pool.query(sql, [clanId]);

    tables[name] = rows;
  }

  return tables;
}

// The names of the networks the clan owns that still have other clans in them.
async function networksOwnedWithOtherMembers(clanId) {
  const { rows } = await pool.query(
    `SELECT n.name
     FROM networks n
     WHERE n.owner_clan_id = $1
       AND EXISTS (SELECT 1 FROM network_members m WHERE m.network_id = n.id AND m.clan_id <> $1)
     ORDER BY n.name`,
    [clanId],
  );

  return rows.map((row) => row.name);
}

// Deletes the clan. Everything that belongs to it goes with it (ranks, points, medals, events, punishments, the
// blacklist and so on), because those tables reference the clan with ON DELETE CASCADE. Returns true when it existed.
async function deleteClan(clanId) {
  const result = await pool.query('DELETE FROM clans WHERE id = $1', [clanId]);

  return result.rowCount > 0;
}

module.exports = { fetchTables, networksOwnedWithOtherMembers, deleteClan };
