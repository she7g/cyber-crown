-- A clan is one Roblox group managed by this system.
-- The API key is stored hashed. Only the prefix is kept in clear text so the key can be looked up.
CREATE TABLE clans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  roblox_group_id BIGINT NOT NULL UNIQUE,
  roblox_universe_id BIGINT,
  points_label TEXT NOT NULL DEFAULT 'Experience',
  discord_guild_id TEXT,
  review_channel_id TEXT,
  announce_channel_id TEXT,
  api_key_prefix TEXT UNIQUE,
  api_key_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
