-- Template for the automatic nickname, for example "[{rank}] {username}". NULL means disabled.
ALTER TABLE clans ADD COLUMN nickname_template TEXT;

-- Which Discord roles a member gets for each Roblox group rank.
-- A rank can give several roles. Rank 0 is the "Guest" rank: linked users who are not in the group.
CREATE TABLE rank_bindings (
  clan_id UUID NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  roblox_rank SMALLINT NOT NULL CHECK (roblox_rank BETWEEN 0 AND 255),
  discord_role_id TEXT NOT NULL,
  PRIMARY KEY (clan_id, roblox_rank, discord_role_id)
);
