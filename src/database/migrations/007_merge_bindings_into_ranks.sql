-- /bindings was merged into /rank: a clan rank linked to a Roblox rank now gives its roles.
-- Nothing is lost: every Roblox rank that only had bindings gets a clan rank, and the roles move to it.
INSERT INTO clan_ranks (clan_id, name, position, roblox_rank)
SELECT b.clan_id,
       'Rank ' || b.roblox_rank,
       COALESCE((SELECT MAX(r.position) FROM clan_ranks r WHERE r.clan_id = b.clan_id), 0)
         + ROW_NUMBER() OVER (PARTITION BY b.clan_id ORDER BY b.roblox_rank),
       b.roblox_rank
FROM (SELECT DISTINCT clan_id, roblox_rank FROM rank_bindings) b
WHERE NOT EXISTS (SELECT 1 FROM clan_ranks r WHERE r.clan_id = b.clan_id AND r.roblox_rank = b.roblox_rank)
ON CONFLICT DO NOTHING;

INSERT INTO rank_roles (rank_id, role_id)
SELECT r.id, b.discord_role_id
FROM rank_bindings b
JOIN clan_ranks r ON r.clan_id = b.clan_id AND r.roblox_rank = b.roblox_rank
ON CONFLICT DO NOTHING;

DROP TABLE rank_bindings;

-- The bindings permissions no longer exist: rank.create and rank.edit cover them.
DELETE FROM permission_grants WHERE permission LIKE 'bindings.%';
