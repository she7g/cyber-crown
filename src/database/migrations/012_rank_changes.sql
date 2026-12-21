-- Every promotion and demotion made through the bot. "auto" means the player reached the XP of the next rank.
CREATE TABLE rank_changes (
  id BIGSERIAL PRIMARY KEY,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  roblox_user_id BIGINT NOT NULL,
  roblox_username TEXT NOT NULL,
  kind TEXT NOT NULL,
  from_rank TEXT,
  to_rank TEXT NOT NULL,
  -- NULL for automatic promotions
  moderator_discord_id TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX rank_changes_player_idx ON rank_changes (clan_id, roblox_user_id, created_at DESC);
