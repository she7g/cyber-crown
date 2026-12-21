-- Event reminders. Each notice is marked when it is sent, so it goes out once even if the bot restarts.
ALTER TABLE events ADD COLUMN reminded_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN started_notified_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN overdue_notified_at TIMESTAMPTZ;

-- Events that were already scheduled before this existed must not send notices for things that already passed.
UPDATE events SET reminded_at = now(), started_notified_at = now(), overdue_notified_at = now() WHERE starts_at <= now();

-- A role that is mentioned in the reminder of every event (optional).
ALTER TABLE clans ADD COLUMN events_role_id TEXT;

-- People who pressed "Remind me" on an event. They are mentioned in its reminder.
CREATE TABLE event_reminders (
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  discord_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, discord_id)
);
