-- Discord punishments (bans, mutes) have a Discord user as target, and that person may have no Roblox account linked.
ALTER TABLE punishments ALTER COLUMN target_roblox_id DROP NOT NULL;
ALTER TABLE punishments ALTER COLUMN target_username DROP NOT NULL;
ALTER TABLE punishments ADD COLUMN target_discord_id TEXT;

CREATE INDEX punishments_target_discord_idx ON punishments (clan_id, target_discord_id, created_at DESC)
  WHERE target_discord_id IS NOT NULL;
