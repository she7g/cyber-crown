-- Who may use each permission in a clan: a Discord role or a specific user.
-- The clan owner always has every permission, so the owner never needs a row here.
CREATE TABLE permission_grants (
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('role', 'user')),
  subject_id TEXT NOT NULL,
  PRIMARY KEY (clan_id, permission, subject_type, subject_id)
);

-- Ranks defined inside the clan. "position" orders them from the lowest rank to the highest.
-- roblox_rank optionally links a rank to a Roblox group rank (0-255), so /update can give its roles.
CREATE TABLE clan_ranks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  roblox_rank SMALLINT CHECK (roblox_rank BETWEEN 0 AND 255),
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  prefix TEXT,
  auto_rank BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (clan_id, roblox_rank)
);

CREATE UNIQUE INDEX clan_ranks_name_key ON clan_ranks (clan_id, lower(name));
CREATE INDEX clan_ranks_order_idx ON clan_ranks (clan_id, position);

-- The Discord roles each rank gives.
CREATE TABLE rank_roles (
  rank_id UUID NOT NULL REFERENCES clan_ranks(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL,
  PRIMARY KEY (rank_id, role_id)
);
