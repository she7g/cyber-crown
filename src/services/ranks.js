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

// All the ranks of a clan are listed in one message, and Discord limits its size, so only a few roles are written per rank.
const MAX_ROLES_SHOWN = 5;

// The roles a rank gives, as mentions. Mentions inside an embed do not ping anyone.
function describeRoles(roleIds) {
  if (roleIds.length === 0) return 'none';

  const shown = roleIds.slice(0, MAX_ROLES_SHOWN).map((id) => `<@&${id}>`).join(', ');

  return roleIds.length > MAX_ROLES_SHOWN ? `${shown} +${roleIds.length - MAX_ROLES_SHOWN} more` : shown;
}

// The name the clan gives to its points, written as a label: "experience" becomes "Experience".
function pointsName(label) {
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : 'XP';
}

function describeRank(rank, pointsLabel) {
  return [
    `ID: ${rank.robloxRank ?? '—'}`,
    `${pointsName(pointsLabel)}: ${rank.xp}`,
    `Roles: ${describeRoles(rank.roleIds)}`,
    `Prefix: ${rank.prefix ?? 'N/A'}`,
    `Auto-rank: ${rank.autoRank ? 'enabled' : 'disabled'}`,
  ].join('\n');
}

function importedName(role) {
  return role.name.trim().slice(0, MAX_NAME_LENGTH) || `Rank ${role.rank}`;
}

// A clan rank that has the same name as a Roblox group rank but another Roblox ID (the group changed the number) gets
// only the ID changed: its XP, prefix, roles and auto-rank stay as they are. Returns the moves that can be done and the
// ones that cannot because another rank, which is not moving, already uses the new ID.
function planMoves(existing, groupRoles) {
  const byName = new Map(existing.map((rank) => [rank.name.toLowerCase(), rank]));

  let pending = groupRoles.flatMap((role) => {
    const rank = byName.get(importedName(role).toLowerCase());

    return rank && rank.robloxRank !== role.rank ? [{ rank, to: role.rank }] : [];
  });

  const conflicts = [];

  // A move that is refused leaves its rank where it is, which can block another move, so this repeats until it settles.
  for (;;) {
    const moving = new Set(pending.map((move) => move.rank.id));
    const taken = new Map(existing.filter((rank) => rank.robloxRank !== null && !moving.has(rank.id)).map((rank) => [rank.robloxRank, rank]));
    const refused = pending.filter((move) => taken.has(move.to));

    if (refused.length === 0) break;

    for (const move of refused) conflicts.push({ name: move.rank.name, to: move.to, heldBy: taken.get(move.to).name });

    pending = pending.filter((move) => !refused.includes(move));
  }

  return { moves: pending, conflicts };
}

// Brings the clan ranks up to date with the ranks of the Roblox group, in the order of the Roblox ranks:
//  - a rank with the same name but another Roblox ID only has its ID changed (result.updated);
//  - a Roblox rank with no clan rank gets a new one (result.created);
//  - the rest is skipped: already linked, over the limit, or an ID change that another rank blocks (result.conflicts).
async function importFromRoblox(clan, groupRoles) {
  const existing = await ranksRepo.listRanks(clan.id);
  const result = { created: 0, updated: [], conflicts: [], skippedLinked: 0, skippedName: 0, skippedLimit: 0 };

  const { moves, conflicts } = planMoves(existing, groupRoles);

  result.conflicts = conflicts;

  if (moves.length > 0) {
    await ranksRepo.relinkRanks(
      clan.id,
      moves.map((move) => ({ rankId: move.rank.id, robloxRank: move.to })),
    );

    result.updated = moves.map((move) => ({ name: move.rank.name, from: move.rank.robloxRank, to: move.to }));

    for (const move of moves) move.rank.robloxRank = move.to;
  }

  const justFixed = new Set(moves.map((move) => move.to));
  const linked = new Set(existing.map((rank) => rank.robloxRank).filter((value) => value !== null));
  const names = new Set(existing.map((rank) => rank.name.toLowerCase()));
  let total = existing.length;

  for (const role of groupRoles) {
    const name = importedName(role);

    if (justFixed.has(role.rank)) {
      continue;
    } else if (linked.has(role.rank)) {
      result.skippedLinked += 1;
    } else if (names.has(name.toLowerCase())) {
      // Same name, and its ID could not change: it is in result.conflicts already.
      continue;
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
  pointsName,
};
