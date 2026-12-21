const rankChanges = require('../services/rankChanges');
const roleSync = require('../services/roleSync');
const { rankLabel } = require('../services/experience');
const { announceRankChange } = require('./rankAnnouncements');

// Runs after points are released: promotes the players who reached the XP of the next rank, gives them the roles
// of the new rank and announces it. It never throws, because the points were already released by then.
async function runAutoPromotion(client, clan, batch) {
  try {
    const { promotions } = await rankChanges.autoPromote({
      clan,
      robloxUserIds: batch.entries.map((entry) => Number(entry.robloxUserId)),
    });

    const guild = clan.discordGuildId ? client.guilds.cache.get(clan.discordGuildId) : null;

    for (const promotion of promotions) {
      if (guild) {
        try {
          await roleSync.applyRank({
            guild,
            clan,
            robloxUserId: promotion.robloxUserId,
            rank: { rank: promotion.to.robloxRank, name: promotion.to.name },
          });
        } catch (error) {
          console.error(`[autorank] Could not update the Discord roles of ${promotion.username}:`, error.message);
        }
      }

      await announceRankChange(client, clan, {
        kind: 'auto',
        username: promotion.username,
        robloxUserId: promotion.robloxUserId,
        from: promotion.from ? rankLabel(promotion.from) : null,
        to: rankLabel(promotion.to),
      });
    }
  } catch (error) {
    console.error('[autorank] Automatic promotion failed:', error);
  }
}

module.exports = { runAutoPromotion };
