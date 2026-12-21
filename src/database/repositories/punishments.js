const pool = require('../pool');

// A punishment targets a Roblox account, a Discord account, or both (when the person is linked).
// sourceClanId is the clan that started it when it was applied through a network.
async function record({
  clanId, type, moderatorDiscordId, sourceClanId = null,
  targetRobloxId = null, targetUsername = null, targetDiscordId = null,
  universeId = null, durationSeconds = null, privateReason = null, displayReason = null, excludeAltAccounts = null,
}) {
  await pool.query(
    `INSERT INTO punishments
       (clan_id, type, target_roblox_id, target_username, target_discord_id, moderator_discord_id, universe_id,
        duration_seconds, private_reason, display_reason, exclude_alt_accounts, source_clan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [clanId, type, targetRobloxId, targetUsername, targetDiscordId, moderatorDiscordId, universeId, durationSeconds, privateReason, displayReason, excludeAltAccounts, sourceClanId],
  );
}

// The most recent punishments of a person in the given clans, newest first. A person can be known by their Roblox
// account, their Discord account, or both: entries that match either one are returned.
async function listForTarget(clanIds, { robloxId = null, discordId = null }, limit = 10) {
  const { rows } = await pool.query(
    `SELECT p.*, c.name AS clan_name, s.name AS source_clan_name
     FROM punishments p
     JOIN clans c ON c.id = p.clan_id
     LEFT JOIN clans s ON s.id = p.source_clan_id
     WHERE p.clan_id = ANY($1::uuid[]) AND (p.target_roblox_id = $2::bigint OR p.target_discord_id = $3::text)
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $4`,
    [clanIds, robloxId, discordId, limit],
  );

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    clanId: row.clan_id,
    clanName: row.clan_name,
    sourceClanId: row.source_clan_id,
    sourceClanName: row.source_clan_name,
    moderatorDiscordId: row.moderator_discord_id,
    universeId: row.universe_id,
    durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
    privateReason: row.private_reason,
    displayReason: row.display_reason,
    excludeAltAccounts: row.exclude_alt_accounts,
    createdAt: row.created_at,
  }));
}

module.exports = { record, listForTarget };
