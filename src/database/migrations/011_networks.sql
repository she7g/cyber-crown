-- A network links clans that want to work together. Each member chooses which features it takes part in.
CREATE TABLE networks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  -- The Discord server of a member that is never hit by a global ban, so banned people can still appeal there.
  appeal_guild_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX networks_name_key ON networks (lower(name));

-- "features" are the things the clan takes part in (see services/networks.js). Empty means nothing yet.
CREATE TABLE network_members (
  network_id UUID NOT NULL REFERENCES networks(id) ON DELETE CASCADE,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  features TEXT[] NOT NULL DEFAULT '{}',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (network_id, clan_id)
);

CREATE INDEX network_members_clan_idx ON network_members (clan_id);

-- A clan joins only after its owner accepts an invitation.
CREATE TABLE network_invites (
  network_id UUID NOT NULL REFERENCES networks(id) ON DELETE CASCADE,
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  invited_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (network_id, clan_id)
);

-- Which clan started a punishment that was applied through a network.
ALTER TABLE punishments ADD COLUMN source_clan_id UUID REFERENCES clans(id) ON DELETE SET NULL;
