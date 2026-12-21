const moderation = require('./moderation');
const blacklistRepo = require('../database/repositories/blacklist');
const moderationLog = require('./moderationLog');

const LIST_LIMIT = 20;

// Adds a Roblox account to the clan's blacklist. Like a ban, it needs a rank above the target's.
async function add({ clan, executor, username, reason, displayReason }) {
  const target = await moderation.lookupTarget(username);

  await moderation.assertCanModerate({ clan, executor, targetRobloxId: target.id });

  const added = await blacklistRepo.add({
    clanId: clan.id,
    robloxUserId: target.id,
    robloxUsername: target.name,
    reason: reason ?? null,
    displayReason: displayReason ?? null,
    addedBy: executor.discordId,
  });

  if (!added) throw new moderation.ModerationError(`${target.name} is already blacklisted.`);

  await moderationLog.record({
    clan,
    actorId: executor.discordId,
    action: 'blacklist.add',
    target: `${target.name} (${target.id})`,
    details: reason ?? null,
  });

  return { target };
}

async function remove({ clan, executor, username }) {
  const target = await moderation.lookupTarget(username);

  if (!(await blacklistRepo.remove(clan.id, target.id))) {
    throw new moderation.ModerationError(`${target.name} is not blacklisted.`);
  }

  await moderationLog.record({
    clan,
    actorId: executor.discordId,
    action: 'blacklist.remove',
    target: `${target.name} (${target.id})`,
  });

  return { target };
}

async function list({ clan, limit = LIST_LIMIT }) {
  const [entries, total] = await Promise.all([blacklistRepo.list(clan.id, limit), blacklistRepo.count(clan.id)]);

  return { entries, total };
}

module.exports = { add, remove, list };
