-- The clan's Roblox Open Cloud API key, encrypted with AES-256-GCM (see services/secrets.js).
ALTER TABLE clans ADD COLUMN roblox_api_key_encrypted TEXT;

-- Games (universes) linked to a clan. Bans and mutes are applied to these.
CREATE TABLE clan_universes (
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  universe_id BIGINT NOT NULL,
  name TEXT,
  PRIMARY KEY (clan_id, universe_id)
);

-- The universe saved when the clan was created becomes its first linked game.
INSERT INTO clan_universes (clan_id, universe_id)
SELECT id, roblox_universe_id FROM clans WHERE roblox_universe_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- History of the punishments applied through the bot.
CREATE TABLE punishments (
  id BIGSERIAL PRIMARY KEY,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  target_roblox_id BIGINT NOT NULL,
  target_username TEXT NOT NULL,
  moderator_discord_id TEXT NOT NULL,
  universe_id BIGINT,
  duration_seconds BIGINT,
  private_reason TEXT,
  display_reason TEXT,
  exclude_alt_accounts BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX punishments_target_idx ON punishments (clan_id, target_roblox_id, created_at DESC);
