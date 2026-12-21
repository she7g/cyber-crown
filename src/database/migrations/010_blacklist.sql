-- Roblox accounts that are blacklisted in a clan. They cannot link their account in that clan's server,
-- get no roles from /update, and the game can check this list when a player joins.
CREATE TABLE blacklist_entries (
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  roblox_user_id BIGINT NOT NULL,
  roblox_username TEXT NOT NULL,
  reason TEXT,
  display_reason TEXT,
  added_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (clan_id, roblox_user_id)
);
