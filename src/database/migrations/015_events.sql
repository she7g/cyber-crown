-- Kinds of events a clan runs, like "Training" or "Patrol".
CREATE TABLE event_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  default_length_minutes INTEGER NOT NULL DEFAULT 60 CHECK (default_length_minutes BETWEEN 5 AND 1440),
  -- Points each attendee gets, sent as pending points that a reviewer must release. 0 means none.
  points INTEGER NOT NULL DEFAULT 0 CHECK (points BETWEEN 0 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX event_types_name_key ON event_types (clan_id, lower(name));

-- Who can host an event type: Discord roles or specific users. The clan owner can host everything.
CREATE TABLE event_type_hosts (
  event_type_id UUID NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('role', 'user')),
  subject_id TEXT NOT NULL,
  PRIMARY KEY (event_type_id, subject_type, subject_id)
);

-- Scheduled events. starts_at is stored in UTC.
CREATE TABLE events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  event_type_id UUID NOT NULL REFERENCES event_types(id) ON DELETE CASCADE,
  host_discord_id TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  length_minutes INTEGER NOT NULL CHECK (length_minutes BETWEEN 5 AND 1440),
  notes TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'finished', 'cancelled')),
  -- Where the announcement was posted, so it can be updated when the event ends.
  channel_id TEXT,
  message_id TEXT,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX events_upcoming_idx ON events (clan_id, starts_at) WHERE status = 'scheduled';

-- Players who attended. added_by is "self" for check-ins, or the Discord ID of the host who added them.
CREATE TABLE event_attendees (
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  roblox_user_id BIGINT NOT NULL,
  roblox_username TEXT NOT NULL,
  added_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, roblox_user_id)
);
