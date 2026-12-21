-- A confirmed link between a Discord account and a Roblox account.
-- Both sides are unique: one Discord account maps to one Roblox account and vice versa.
CREATE TABLE account_links (
  discord_id TEXT PRIMARY KEY,
  roblox_user_id BIGINT NOT NULL UNIQUE,
  roblox_username TEXT NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A pending verification: the user must put the code in their Roblox profile description.
-- Only one pending verification per Discord account; starting a new one replaces the old one.
CREATE TABLE link_verifications (
  discord_id TEXT PRIMARY KEY,
  roblox_user_id BIGINT NOT NULL,
  roblox_username TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
