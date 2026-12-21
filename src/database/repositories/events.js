const pool = require('../pool');

// Note: node-postgres returns BIGINT and COUNT values as strings.
function toEvent(row) {
  return {
    id: row.id,
    clanId: row.clan_id,
    typeId: row.event_type_id,
    typeName: row.type_name,
    typePoints: row.type_points,
    hostDiscordId: row.host_discord_id,
    startsAt: row.starts_at,
    lengthMinutes: row.length_minutes,
    notes: row.notes,
    status: row.status,
    channelId: row.channel_id,
    messageId: row.message_id,
  };
}

const EVENT_SELECT = `
  SELECT e.*, t.name AS type_name, t.points AS type_points
  FROM events e
  JOIN event_types t ON t.id = e.event_type_id`;

async function getEvent(clanId, eventId) {
  const { rows } = await pool.query(`${EVENT_SELECT} WHERE e.clan_id = $1 AND e.id = $2`, [clanId, eventId]);
  return rows[0] ? toEvent(rows[0]) : null;
}

async function createEvent({ clanId, typeId, hostDiscordId, startsAt, lengthMinutes, notes }) {
  const { rows } = await pool.query(
    `INSERT INTO events (clan_id, event_type_id, host_discord_id, starts_at, length_minutes, notes)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [clanId, typeId, hostDiscordId, startsAt, lengthMinutes, notes],
  );

  return getEvent(clanId, rows[0].id);
}

// Events that are still to happen (or to be finished), soonest first.
async function listScheduled(clanId, limit) {
  const { rows } = await pool.query(
    `${EVENT_SELECT} WHERE e.clan_id = $1 AND e.status = 'scheduled' ORDER BY e.starts_at LIMIT $2`,
    [clanId, limit],
  );

  return rows.map(toEvent);
}

// Where the announcement of the event was posted, so it can be updated later.
async function setMessage(eventId, channelId, messageId) {
  await pool.query('UPDATE events SET channel_id = $2, message_id = $3 WHERE id = $1', [eventId, channelId, messageId]);
}

// Moves a scheduled event to "finished" or "cancelled". Returns false when it was not scheduled anymore.
async function transition(eventId, status) {
  const result = await pool.query(
    `UPDATE events
     SET status = $2::text, finished_at = CASE WHEN $2::text = 'finished' THEN now() ELSE finished_at END
     WHERE id = $1 AND status = 'scheduled'`,
    [eventId, status],
  );

  return result.rowCount > 0;
}

async function countScheduledForType(typeId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*) AS total FROM events WHERE event_type_id = $1 AND status = 'scheduled'`,
    [typeId],
  );

  return Number(rows[0].total);
}

// Returns true when the player was added, false when they were already in.
async function addAttendee({ eventId, robloxUserId, username, addedBy }) {
  const result = await pool.query(
    `INSERT INTO event_attendees (event_id, roblox_user_id, roblox_username, added_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING`,
    [eventId, robloxUserId, username, addedBy],
  );

  return result.rowCount > 0;
}

// Returns true when the player was in and is not anymore.
async function removeAttendee(eventId, robloxUserId) {
  const result = await pool.query('DELETE FROM event_attendees WHERE event_id = $1 AND roblox_user_id = $2', [eventId, robloxUserId]);
  return result.rowCount > 0;
}

async function listAttendees(eventId) {
  const { rows } = await pool.query(
    'SELECT roblox_user_id, roblox_username, added_by FROM event_attendees WHERE event_id = $1 ORDER BY created_at',
    [eventId],
  );

  return rows.map((row) => ({ robloxUserId: row.roblox_user_id, username: row.roblox_username, addedBy: row.added_by }));
}

const CLAIM_COLUMNS = { reminded: 'reminded_at', started: 'started_notified_at', overdue: 'overdue_notified_at' };

// Finds the scheduled events whose moment falls in (after, before] and whose notice was not sent yet, and marks the
// notice as sent in the same statement. kind is "reminded" or "started" (moment = the start) or "overdue" (moment = the end).
// Returns [{ id, clanId }]. The column name comes from the fixed list above, never from a user.
async function claimNotifications(kind, { after, before }) {
  const column = CLAIM_COLUMNS[kind];
  const moment = kind === 'overdue' ? `(starts_at + length_minutes * interval '1 minute')` : 'starts_at';

  const { rows } = await pool.query(
    `UPDATE events SET ${column} = now()
     WHERE id IN (
       SELECT id FROM events
       WHERE status = 'scheduled' AND ${column} IS NULL AND ${moment} > $1 AND ${moment} <= $2
     )
     RETURNING id, clan_id`,
    [after, before],
  );

  return rows.map((row) => ({ id: row.id, clanId: row.clan_id }));
}

// The first call subscribes the person to the reminder of the event and returns true. Calling again unsubscribes (false).
async function toggleReminder(eventId, discordId) {
  const inserted = await pool.query(
    'INSERT INTO event_reminders (event_id, discord_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [eventId, discordId],
  );

  if (inserted.rowCount > 0) return true;

  await pool.query('DELETE FROM event_reminders WHERE event_id = $1 AND discord_id = $2', [eventId, discordId]);

  return false;
}

async function listReminders(eventId) {
  const { rows } = await pool.query('SELECT discord_id FROM event_reminders WHERE event_id = $1 ORDER BY created_at', [eventId]);

  return rows.map((row) => row.discord_id);
}

module.exports = {
  getEvent,
  createEvent,
  listScheduled,
  setMessage,
  transition,
  countScheduledForType,
  addAttendee,
  removeAttendee,
  listAttendees,
  claimNotifications,
  toggleReminder,
  listReminders,
};
