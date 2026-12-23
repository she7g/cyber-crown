const roblox = require('./roblox');
const accountLinks = require('../database/repositories/accountLinks');
const blacklistRepo = require('../database/repositories/blacklist');
const ranksRepo = require('../database/repositories/ranks');
const { addDebugNote } = require('../debug');

// How long a Roblox rank is remembered, so checking does not ask Roblox every time. Short, so a demotion counts soon.
const CACHE_TTL_MS = 30 * 1000;
// Discord gives a command 3 seconds to answer, and the permission check comes before the answer.
const LOOKUP_TIMEOUT_MS = 1800;
const MAX_CACHED = 1000;

const cache = new Map();

async function groupRankNumber(robloxUserId, groupId, now) {
  const key = `${groupId}:${robloxUserId}`;
  const cached = cache.get(key);

  if (cached && cached.expiresAt > now) return cached.number;

  let timer;
  const tooSlow = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Roblox took too long to answer')), LOOKUP_TIMEOUT_MS);
  });

  const { rank } = await Promise.race([roblox.getGroupRank(robloxUserId, groupId), tooSlow]).finally(() => clearTimeout(timer));

  if (cache.size >= MAX_CACHED) cache.clear();
  cache.set(key, { number: rank, expiresAt: now + CACHE_TTL_MS });

  return rank;
}

// Whether a person holds one of the clan ranks that have the permission: the Roblox group rank of the account they linked
// with /link is the Roblox ID of one of those ranks. It answers no when in doubt: no linked account, a blacklisted
// account, a rank that is not in the group, or Roblox not answering.
async function holdsGrantedRank({ clan, discordId, grants, now = Date.now() }) {
  const rankIds = new Set(grants.filter((grant) => grant.subjectType === 'rank').map((grant) => grant.subjectId));

  if (rankIds.size === 0) return false;

  const link = await accountLinks.getLinkByDiscordId(discordId);

  if (!link || (await blacklistRepo.isBlacklisted(clan.id, link.robloxUserId))) return false;

  let number;

  try {
    number = await groupRankNumber(link.robloxUserId, clan.robloxGroupId, now);
  } catch (error) {
    addDebugNote(`Could not check the rank permission: ${error.message}`);
    return false;
  }

  // 0 means they are not in the group.
  if (number === 0) return false;

  const ranks = await ranksRepo.listRanks(clan.id);

  return ranks.some((rank) => rankIds.has(rank.id) && rank.robloxRank === number);
}

function clearRankCache() {
  cache.clear();
}

module.exports = { holdsGrantedRank, clearRankCache };
