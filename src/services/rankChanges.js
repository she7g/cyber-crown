const moderation = require('./moderation');
const openCloud = require('./openCloud');
const roblox = require('./roblox');
const { rankLabel } = require('./experience');
const accountLinks = require('../database/repositories/accountLinks');
const pointsRepo = require('../database/repositories/points');
const ranksRepo = require('../database/repositories/ranks');
const rankChangesRepo = require('../database/repositories/rankChanges');
const moderationLog = require('./moderationLog');

// Roblox does not let Open Cloud give the Guest (0) or Owner (255) rank.
const UNASSIGNABLE_ROBLOX_RANKS = new Set([0, 255]);

function isAssignable(rank) {
  return rank.robloxRank !== null && !UNASSIGNABLE_ROBLOX_RANKS.has(rank.robloxRank);
}

// Auto-rank climbs the ladder one rank at a time. The next rank needs auto-rank turned on and its XP reached.
// A locked rank, or one the API cannot give, stops the climb. Returns the highest rank reached, or null.
function climb({ ranks, robloxRankNumber, points }) {
  let index = ranks.findIndex((rank) => rank.robloxRank === robloxRankNumber);

  if (index === -1) return null;

  let reached = null;

  while (index + 1 < ranks.length) {
    const next = ranks[index + 1];

    if (!next.autoRank || !isAssignable(next) || next.xp > points) break;

    reached = next;
    index += 1;
  }

  return reached;
}

// The rank a promotion or demotion leads to: the one picked, or the next one in the ladder.
function pickDestination({ ranks, index, direction, rankId }) {
  const promoting = direction === 'promote';

  if (rankId) {
    const chosen = ranks.findIndex((rank) => rank.id === rankId);

    if (chosen === -1) throw new moderation.ModerationError('That rank does not exist.');
    if (promoting ? chosen <= index : chosen >= index) {
      throw new moderation.ModerationError(`${rankLabel(ranks[chosen])} is not ${promoting ? 'above' : 'below'} their current rank.`);
    }

    return ranks[chosen];
  }

  const destination = ranks[promoting ? index + 1 : index - 1];

  if (!destination) throw new moderation.ModerationError(`They are already at the ${promoting ? 'highest' : 'lowest'} rank.`);

  return destination;
}

// The ID of the Roblox group rank with that number. "cache" keeps the list for several lookups.
async function roleIdFor(groupId, robloxRankNumber, cache) {
  if (!cache.roles) cache.roles = await moderation.withRoblox(() => roblox.getGroupRoles(groupId));

  if (!cache.roles) throw new moderation.ModerationError('Roblox did not find the group of this clan.');

  const role = cache.roles.find((candidate) => candidate.rank === robloxRankNumber);

  if (!role) throw new moderation.ModerationError(`The Roblox group has no rank number ${robloxRankNumber}.`);

  return role.id;
}

async function resolveRobloxTarget({ username, discordUserId, robloxUserId }) {
  // The game knows players by ID, so the API gives IDs instead of names.
  if (robloxUserId) {
    const names = await moderation.withRoblox(() => roblox.getUsersByIds([Number(robloxUserId)]));
    const name = names?.get(Number(robloxUserId));

    if (!name) throw new moderation.ModerationError(`No Roblox account found with the ID ${robloxUserId}.`);

    return { id: Number(robloxUserId), name };
  }

  if (username) return moderation.lookupTarget(username);

  if (!discordUserId) throw new moderation.ModerationError('Give a Roblox username or pick a Discord user.');

  const link = await accountLinks.getLinkByDiscordId(discordUserId);

  if (!link) throw new moderation.ModerationError('That member has not linked a Roblox account.');

  return { id: link.robloxUserId, name: link.robloxUsername };
}

// Moves a player one rank up or down the clan's ladder (or to a chosen rank) in the Roblox group.
// direction is "promote" or "demote". executor = { discordId, isOwner }.
async function changeRank({ clan, executor, username, discordUserId, robloxUserId, direction, rankId, reason }) {
  const target = await resolveRobloxTarget({ username, discordUserId, robloxUserId });
  const { mine } = await moderation.assertCanModerate({ clan, executor, targetRobloxId: target.id });

  const ranks = await ranksRepo.listRanks(clan.id);
  const current = await moderation.withRoblox(() => roblox.getGroupRank(target.id, clan.robloxGroupId));
  const index = ranks.findIndex((rank) => rank.robloxRank === current.rank);

  if (index === -1) {
    throw new moderation.ModerationError(`${target.name} is ${current.name} in the group, and that rank is not linked to a clan rank. Link it with \`/rank edit\`.`);
  }

  const destination = pickDestination({ ranks, index, direction, rankId });

  if (!isAssignable(destination)) {
    throw new moderation.ModerationError(
      destination.robloxRank === null
        ? `${rankLabel(destination)} is not linked to a Roblox rank. Link it with \`/rank edit\`.`
        : `Roblox does not let bots give the Guest or Owner rank, so I cannot move them to ${rankLabel(destination)}.`,
    );
  }

  // Nobody promotes someone to their own rank or above it (the clan owner can).
  if (!executor.isOwner && direction === 'promote' && destination.robloxRank >= mine.rank) {
    throw new moderation.ModerationError('You can only promote people to a rank below yours.');
  }

  const apiKey = await moderation.getApiKey(clan);
  const roleId = await roleIdFor(clan.robloxGroupId, destination.robloxRank, {});

  await moderation.withRoblox(() => openCloud.setGroupRole({ apiKey, groupId: clan.robloxGroupId, userId: target.id, roleId }));

  await rankChangesRepo.record({
    clanId: clan.id,
    robloxUserId: target.id,
    username: target.name,
    kind: direction,
    fromRank: rankLabel(ranks[index]),
    toRank: rankLabel(destination),
    moderatorDiscordId: executor.discordId,
    reason: reason ?? null,
  });

  await moderationLog.record({
    clan,
    actorId: executor.discordId,
    action: direction,
    target: `${target.name} (${target.id})`,
    details: `${rankLabel(ranks[index])} → ${rankLabel(destination)}${reason ? ` • ${reason}` : ''}`,
  });

  return { target, from: ranks[index], to: destination, kind: direction };
}

// Promotes the players who reached the XP of the next rank. It is meant to run after points are released.
// One player failing never stops the others. Returns { promotions, failures, skipped } where skipped explains
// why nothing was tried (no unlocked rank, or no usable Roblox key).
async function autoPromote({ clan, robloxUserIds }) {
  const ranks = await ranksRepo.listRanks(clan.id);

  if (!ranks.some((rank) => rank.autoRank && isAssignable(rank))) {
    return { promotions: [], failures: [], skipped: 'no rank has auto-rank turned on' };
  }

  let apiKey;

  try {
    apiKey = await moderation.getApiKey(clan);
  } catch (error) {
    if (error instanceof moderation.ModerationError) return { promotions: [], failures: [], skipped: error.message };
    throw error;
  }

  const unlockedXp = ranks.filter((rank) => rank.autoRank && isAssignable(rank)).map((rank) => rank.xp);
  const promotions = [];
  const failures = [];
  const cache = {};

  for (const userId of robloxUserIds) {
    try {
      const balance = await pointsRepo.getBalance(clan.id, userId);

      // Without enough XP for any unlocked rank there is nothing to check, so Roblox is not even asked.
      if (!unlockedXp.some((xp) => xp <= balance.approved)) continue;

      const current = await roblox.getGroupRank(userId, clan.robloxGroupId);
      const reached = climb({ ranks, robloxRankNumber: current.rank, points: balance.approved });

      if (!reached) continue;

      const roleId = await roleIdFor(clan.robloxGroupId, reached.robloxRank, cache);

      await openCloud.setGroupRole({ apiKey, groupId: clan.robloxGroupId, userId, roleId });

      promotions.push({
        robloxUserId: userId,
        from: ranks.find((rank) => rank.robloxRank === current.rank),
        to: reached,
        points: balance.approved,
      });
    } catch (error) {
      console.error(`[autorank] Could not check or promote ${userId}:`, error.message);
      failures.push({ robloxUserId: userId, error: error.message });
    }
  }

  // The history needs the usernames, so they are looked up once for everyone who was promoted.
  if (promotions.length > 0) {
    const names = await roblox.getUsersByIds(promotions.map((promotion) => Number(promotion.robloxUserId))).catch(() => new Map());

    for (const promotion of promotions) {
      promotion.username = names.get(Number(promotion.robloxUserId)) ?? String(promotion.robloxUserId);

      await rankChangesRepo
        .record({
          clanId: clan.id,
          robloxUserId: promotion.robloxUserId,
          username: promotion.username,
          kind: 'auto',
          fromRank: promotion.from ? rankLabel(promotion.from) : null,
          toRank: rankLabel(promotion.to),
          moderatorDiscordId: null,
          reason: `${promotion.points} ${clan.pointsLabel}`,
        })
        .catch((error) => console.error('[autorank] Could not record the promotion:', error.message));
    }
  }

  return { promotions, failures, skipped: null };
}

module.exports = { isAssignable, climb, pickDestination, resolveRobloxTarget, changeRank, autoPromote };
