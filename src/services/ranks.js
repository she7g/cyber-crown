const ranksRepo = require('../database/repositories/ranks');

const MAX_RANKS_PER_CLAN = 25;
const MAX_NAME_LENGTH = 32;
const MAX_PREFIX_LENGTH = 16;
const RANK_ID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The message of a RankError is safe to show to users.
class RankError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RankError';
  }
}

// Rank options arrive from autocomplete as IDs. Typing free text instead of picking one gives something else.
function assertRankId(rankId) {
  if (!RANK_ID_FORMAT.test(rankId ?? '')) throw new RankError('Pick a rank from the list that appears while you type.');
}

function normalizeName(name) {
  const trimmed = name.trim();

  if (!trimmed) throw new RankError('The rank name cannot be empty.');
  if (trimmed.length > MAX_NAME_LENGTH) throw new RankError(`The rank name can have at most ${MAX_NAME_LENGTH} characters.`);

  return trimmed;
}

// "off" (or an empty value) removes the prefix, which is stored as null.
function normalizePrefix(value) {
  const trimmed = value.trim();

  if (trimmed === '' || trimmed.toLowerCase() === 'off') return null;
  if (trimmed.length > MAX_PREFIX_LENGTH) throw new RankError(`The prefix can have at most ${MAX_PREFIX_LENGTH} characters.`);

  return trimmed;
}

function rethrow(error) {
  if (error instanceof ranksRepo.DuplicateRankError) {
    throw new RankError(
      error.reason === 'name' ? 'A rank with that name already exists.' : 'Another rank already uses that Roblox rank ID.',
    );
  }
  throw error;
}

async function createRank(clan, { name, robloxRank, xp, prefix, autoRank }) {
  const existing = await ranksRepo.listRanks(clan.id);

  if (existing.length >= MAX_RANKS_PER_CLAN) throw new RankError(`A clan can have at most ${MAX_RANKS_PER_CLAN} ranks.`);

  try {
    return await ranksRepo.createRank(clan.id, {
      name: normalizeName(name),
      robloxRank: robloxRank ?? null,
      xp: xp ?? 0,
      prefix: prefix == null ? null : normalizePrefix(prefix),
      autoRank: autoRank ?? false,
    });
  } catch (error) {
    return rethrow(error);
  }
}

// Options that were not given (null or undefined) keep their current value.
async function editRank(clan, rankId, { name, robloxRank, xp, prefix, autoRank }) {
  assertRankId(rankId);

  try {
    const rank = await ranksRepo.updateRank(clan.id, rankId, {
      name: name == null ? undefined : normalizeName(name),
      robloxRank: robloxRank ?? undefined,
      xp: xp ?? undefined,
      prefix: prefix == null ? undefined : normalizePrefix(prefix),
      autoRank: autoRank ?? undefined,
    });

    if (!rank) throw new RankError('That rank no longer exists.');

    return rank;
  } catch (error) {
    return rethrow(error);
  }
}

async function deleteRank(clan, rankId) {
  assertRankId(rankId);

  if (!(await ranksRepo.deleteRank(clan.id, rankId))) throw new RankError('That rank no longer exists.');
}

async function setRoles(clan, rankId, roleIds) {
  assertRankId(rankId);

  if (!(await ranksRepo.setRankRoles(clan.id, rankId, roleIds))) throw new RankError('That rank no longer exists.');
}

async function moveRank(clan, rankId, direction) {
  assertRankId(rankId);

  return ranksRepo.moveRank(clan.id, rankId, direction);
}

// The rank plus where it sits in the order, used by the edit panel.
async function getPanelData(clan, rankId) {
  assertRankId(rankId);

  const ranks = await ranksRepo.listRanks(clan.id);
  const index = ranks.findIndex((rank) => rank.id === rankId);

  if (index === -1) throw new RankError('That rank no longer exists.');

  return { rank: ranks[index], index, total: ranks.length };
}

function describeRank(rank) {
  return [
    `ID: ${rank.robloxRank ?? '—'}`,
    `XP: ${rank.xp}`,
    `Roles: ${rank.roleIds.length} bound`,
    `Prefix: ${rank.prefix ?? 'N/A'}`,
    `Auto-rank: ${rank.autoRank ? 'enabled' : 'disabled'}`,
  ].join('\n');
}

// Creates a clan rank for every Roblox group rank that has none yet, in the order of the Roblox ranks.
// Returns how many were created and how many were skipped (already linked, same name, or over the limit).
async function importFromRoblox(clan, groupRoles) {
  const existing = await ranksRepo.listRanks(clan.id);
  const linked = new Set(existing.map((rank) => rank.robloxRank).filter((value) => value !== null));
  const names = new Set(existing.map((rank) => rank.name.toLowerCase()));
  const result = { created: 0, skippedLinked: 0, skippedName: 0, skippedLimit: 0 };
  let total = existing.length;

  for (const role of groupRoles) {
    const name = role.name.trim().slice(0, MAX_NAME_LENGTH) || `Rank ${role.rank}`;

    if (linked.has(role.rank)) {
      result.skippedLinked += 1;
    } else if (names.has(name.toLowerCase())) {
      result.skippedName += 1;
    } else if (total >= MAX_RANKS_PER_CLAN) {
      result.skippedLimit += 1;
    } else {
      try {
        await ranksRepo.createRank(clan.id, { name, robloxRank: role.rank, xp: 0, prefix: null, autoRank: false });
        names.add(name.toLowerCase());
        total += 1;
        result.created += 1;
      } catch (error) {
        if (!(error instanceof ranksRepo.DuplicateRankError)) throw error;
        result.skippedName += 1;
      }
    }
  }

  return result;
}

module.exports = {
  RankError,
  importFromRoblox,
  MAX_RANKS_PER_CLAN,
  normalizeName,
  normalizePrefix,
  createRank,
  editRank,
  deleteRank,
  setRoles,
  moveRank,
  getPanelData,
  describeRank,
};
