const moderation = require('./moderation');
const moderationLog = require('./moderationLog');
const points = require('./points');
const { resolveRobloxTarget } = require('./rankChanges');
const pointsRepo = require('../database/repositories/points');

const MAX_XP = 1000000;
const MAX_USERS = 20;
const ACTIONS = ['add', 'remove', 'set'];
const MENTION = /^<@!?(\d{15,25})>$/;
const ROBLOX_USERNAME = /^\w{3,20}$/;

// The message of an XpChangeError is safe to show to users.
class XpChangeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'XpChangeError';
  }
}

// Reads "users": Discord mentions and Roblox usernames separated by spaces or commas. Repeated ones count once.
// Returns { targets: [{ label, discordUserId } | { label, username }], invalid: [text] }.
function parseUsers(text) {
  const tokens = String(text).match(/<@[!&]?\d+>|<#\d+>|[^\s,<]+|</g) ?? [];
  const targets = new Map();
  const invalid = [];

  for (const token of tokens) {
    const mention = MENTION.exec(token);

    if (mention) {
      targets.set(`discord:${mention[1]}`, { label: token, discordUserId: mention[1] });
    } else if (ROBLOX_USERNAME.test(token)) {
      targets.set(`roblox:${token.toLowerCase()}`, { label: token, username: token });
    } else {
      invalid.push(token);
    }
  }

  return { targets: [...targets.values()], invalid };
}

function assertAmount(action, amount) {
  if (!ACTIONS.includes(action)) throw new XpChangeError('The action must be add, remove or set.');

  const minimum = action === 'set' ? 0 : 1;

  if (!Number.isInteger(amount) || amount < minimum || amount > MAX_XP) {
    throw new XpChangeError(`The amount must be a whole number from ${minimum} to ${MAX_XP}.`);
  }
}

// Changes the XP of one player. "add" and "remove" work from the current XP, never going below 0.
function changeOne({ clan, robloxUserId, action, amount, reason, reviewer }) {
  if (action === 'set') return points.setBalance({ clan, robloxUserId, xp: amount, reason, reviewer });

  return pointsRepo.setApprovedBalance({
    clanId: clan.id,
    robloxUserId,
    delta: action === 'add' ? amount : -amount,
    max: MAX_XP,
    reason: reason ?? `XP ${action === 'add' ? 'added' : 'removed'} by a moderator`,
    reviewer,
  });
}

// Applies the change to everyone in the list, one at a time. One player failing never stops the others. Each player is
// checked like any moderation (you cannot change your own XP or that of someone who ranks above you) and counts towards
// Anti-Nuke: when the limit is reached the rest is not done.
// executor = { discordId, isOwner }. Returns { results, increased, verdict }:
//  results  - one { label, name, previous, current } or { label, error } per player, in order;
//  increased - Roblox IDs of the players whose XP went up (they may now reach the next rank);
//  verdict  - the Anti-Nuke answer that stopped the run, or null.
async function changeMany({ clan, executor, targets, action, amount, reason }) {
  assertAmount(action, amount);

  if (targets.length === 0) throw new XpChangeError('Give at least one Roblox username or Discord mention in `users`.');
  if (targets.length > MAX_USERS) throw new XpChangeError(`At most ${MAX_USERS} players at a time.`);

  const results = [];
  const increased = [];
  let verdict = null;

  for (const target of targets) {
    try {
      if (!verdict) {
        const check = await moderationLog.checkLimit({ clan, actorId: executor.discordId, actorIsOwner: executor.isOwner });

        if (!check.allowed) verdict = check;
      }

      if (verdict) {
        results.push({ label: target.label, error: 'not done: Anti-Nuke limit reached' });
        continue;
      }

      const player = await resolveRobloxTarget({ username: target.username, discordUserId: target.discordUserId });

      await moderation.assertCanModerate({ clan, executor, targetRobloxId: player.id });

      const change = await changeOne({ clan, robloxUserId: Number(player.id), action, amount, reason, reviewer: executor.discordId });

      results.push({ label: target.label, name: player.name, previous: change.previous, current: change.current });

      if (!change.changed) continue;

      if (change.current > change.previous) increased.push(Number(player.id));

      await moderationLog.record({
        clan,
        actorId: executor.discordId,
        action: 'xp.set',
        target: `${player.name} (${player.id})`,
        details: `${action} ${amount}: ${change.previous} → ${change.current} ${clan.pointsLabel}${reason ? ` • ${reason}` : ''}`,
      });
    } catch (error) {
      const expected = error instanceof moderation.ModerationError || error instanceof points.PointsError;

      if (!expected) console.error(`[setxp] Could not change the XP of ${target.label}:`, error);

      results.push({ label: target.label, error: expected ? error.message : 'something went wrong' });
    }
  }

  return { results, increased, verdict };
}

// The reply, one line per player, short enough for a Discord message.
function summarize({ results, invalid, pointsLabel }) {
  const lines = results.map((result) => {
    if (result.error) return `⚠️ ${result.label}: ${result.error}`;
    if (result.previous === result.current) return `▫️ **${result.name}**: stays at ${result.current} ${pointsLabel}`;

    return `✅ **${result.name}**: ${result.previous} → ${result.current} ${pointsLabel}`;
  });

  if (invalid.length > 0) lines.push(`⚠️ Not understood: ${invalid.slice(0, 10).join(' ').slice(0, 200)}`);

  const text = lines.join('\n');

  return text.length > 1900 ? `${text.slice(0, 1897)}…` : text;
}

module.exports = { MAX_XP, MAX_USERS, XpChangeError, parseUsers, changeMany, summarize };
