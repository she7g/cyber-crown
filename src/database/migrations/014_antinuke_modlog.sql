-- Where moderation actions are posted, and the Anti-Nuke settings of the clan.
-- Anti-Nuke stops a moderator who does too many destructive actions (bans, mutes, blacklist adds, demotions) in a short time.
ALTER TABLE clans ADD COLUMN log_channel_id TEXT;
ALTER TABLE clans ADD COLUMN antinuke_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE clans ADD COLUMN antinuke_limit INTEGER NOT NULL DEFAULT 10 CHECK (antinuke_limit BETWEEN 1 AND 100);
ALTER TABLE clans ADD COLUMN antinuke_window_minutes INTEGER NOT NULL DEFAULT 10 CHECK (antinuke_window_minutes BETWEEN 1 AND 1440);

-- Everything moderators do. "target" and "details" are text ready to show, and can contain mentions.
CREATE TABLE moderation_log (
  id BIGSERIAL PRIMARY KEY,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  actor_discord_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  details TEXT,
  destructive BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX moderation_log_actor_idx ON moderation_log (clan_id, actor_discord_id, created_at DESC);
CREATE INDEX moderation_log_recent_idx ON moderation_log (clan_id, created_at DESC);

-- Moderators who lost their permissions, by Anti-Nuke or by the clan owner. The row is removed when it is lifted.
CREATE TABLE moderator_suspensions (
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  discord_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  automatic BOOLEAN NOT NULL,
  -- NULL for automatic suspensions
  suspended_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (clan_id, discord_id)
);
