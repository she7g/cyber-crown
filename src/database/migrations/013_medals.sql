-- Medals a clan can award to players.
CREATE TABLE medals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  emoji TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX medals_name_key ON medals (clan_id, lower(name));

-- A medal given to a Roblox account. Taking it back keeps the row (revoked_at), so the history stays.
CREATE TABLE medal_awards (
  id BIGSERIAL PRIMARY KEY,
  medal_id UUID NOT NULL REFERENCES medals(id) ON DELETE CASCADE,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  roblox_user_id BIGINT NOT NULL,
  roblox_username TEXT NOT NULL,
  awarded_by TEXT NOT NULL,
  reason TEXT,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  revoked_by TEXT
);

-- A player holds a medal at most once at a time, but can get it again after it was taken back.
CREATE UNIQUE INDEX medal_awards_active_key ON medal_awards (medal_id, roblox_user_id) WHERE revoked_at IS NULL;
CREATE INDEX medal_awards_player_idx ON medal_awards (clan_id, roblox_user_id);
