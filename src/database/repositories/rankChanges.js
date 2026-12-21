const pool = require('../pool');

// kind is "promote", "demote" or "auto". fromRank and toRank are the names shown to people, like "[T]: Trooper".
async function record({ clanId, robloxUserId, username, kind, fromRank = null, toRank, moderatorDiscordId = null, reason = null }) {
  await pool.query(
    `INSERT INTO rank_changes
       (clan_id, roblox_user_id, roblox_username, kind, from_rank, to_rank, moderator_discord_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [clanId, robloxUserId, username, kind, fromRank, toRank, moderatorDiscordId, reason],
  );
}

module.exports = { record };
