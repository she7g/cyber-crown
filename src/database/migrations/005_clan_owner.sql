-- The Discord user who owns the clan and can manage its settings.
-- NULL means the clan belongs to the bot owner (clans created before owners existed).
ALTER TABLE clans ADD COLUMN owner_discord_id TEXT;

-- One clan per Discord server. The index is only created when no server has two clans yet,
-- so the migration never fails on old test data. The application also checks this rule.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM clans WHERE discord_guild_id IS NOT NULL GROUP BY discord_guild_id HAVING COUNT(*) > 1
  ) THEN
    CREATE UNIQUE INDEX clans_discord_guild_id_key ON clans (discord_guild_id) WHERE discord_guild_id IS NOT NULL;
  END IF;
END
$$;
