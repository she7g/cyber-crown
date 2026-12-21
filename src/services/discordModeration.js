const accountLinks = require('../database/repositories/accountLinks');
const punishmentsRepo = require('../database/repositories/punishments');
const moderationLog = require('./moderationLog');
const { formatDuration } = require('./duration');

const MAX_MUTE_SECONDS = 28 * 24 * 60 * 60; // the longest timeout Discord allows

// The message of a DiscordModerationError is safe to show to users.
class DiscordModerationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DiscordModerationError';
  }
}

// Turns the Discord API errors people can fix into friendly messages. Anything else is returned as it is.
function translate(error, permission) {
  if (error?.code === 50013) {
    return new DiscordModerationError(`I do not have the ${permission} permission, or my role is too low for this. Check my role in Server Settings.`);
  }
  if (error?.code === 10026) return new DiscordModerationError('That user is not banned.');

  return error;
}

function auditReason(executorMember, reason) {
  return `${reason ?? 'No reason given'} (by ${executorMember.displayName ?? executorMember.id})`.slice(0, 512);
}

async function fetchMember(guild, userId) {
  return guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
}

// Nobody moderates themselves or the server owner. Moderators can only act on members whose highest role is
// below theirs. The clan owner can act on anyone else. Users who are not in the server have no roles to compare.
function assertCanActOn({ guild, executorMember, executorIsOwner, user, member }) {
  if (user.id === executorMember.id) throw new DiscordModerationError('You cannot moderate yourself.');
  if (user.id === guild.ownerId) throw new DiscordModerationError('You cannot moderate the server owner.');

  if (member && !executorIsOwner && member.roles.highest.position >= executorMember.roles.highest.position) {
    throw new DiscordModerationError('You can only act on members whose highest role is below yours.');
  }
}

// Saves the punishment under the Discord account and, when the person is linked, under their Roblox account too,
// so /punishments shows everything about them in one place.
async function save(clan, type, { executorMember, user, durationSeconds = null, reason = null }) {
  const link = await accountLinks.getLinkByDiscordId(user.id);

  await punishmentsRepo.record({
    clanId: clan.id,
    type,
    moderatorDiscordId: executorMember.id,
    targetDiscordId: user.id,
    targetRobloxId: link ? link.robloxUserId : null,
    targetUsername: link ? link.robloxUsername : user.username,
    durationSeconds,
    privateReason: reason,
  });

  await moderationLog.record({
    clan,
    actorId: executorMember.id,
    action: type,
    target: `<@${user.id}>`,
    details: [durationSeconds === null ? null : formatDuration(durationSeconds), reason].filter(Boolean).join(' • ') || null,
  });
}

// Bans a user from the server. The user does not need to be a member.
async function ban({ clan, guild, executorMember, executorIsOwner, user, reason, deleteMessageSeconds = 0 }) {
  const member = await fetchMember(guild, user.id);

  assertCanActOn({ guild, executorMember, executorIsOwner, user, member });

  if (member && !member.bannable) {
    throw new DiscordModerationError('I cannot ban that member. Their highest role is above mine.');
  }

  try {
    await guild.members.ban(user.id, { reason: auditReason(executorMember, reason), deleteMessageSeconds });
  } catch (error) {
    throw translate(error, 'Ban Members');
  }

  await save(clan, 'discordban', { executorMember, user, reason });
}

async function unban({ clan, guild, executorMember, user, reason }) {
  try {
    await guild.members.unban(user.id, auditReason(executorMember, reason));
  } catch (error) {
    throw translate(error, 'Ban Members');
  }

  await save(clan, 'discordunban', { executorMember, user, reason });
}

// A mute is a Discord timeout: the member cannot talk, react or join voice for a while (28 days at most).
async function mute({ clan, guild, executorMember, executorIsOwner, user, durationSeconds, reason }) {
  if (durationSeconds === null || durationSeconds > MAX_MUTE_SECONDS) {
    throw new DiscordModerationError('A mute lasts at most 28 days. Use something like 30m, 12h or 7d.');
  }

  const member = await fetchMember(guild, user.id);

  if (!member) throw new DiscordModerationError('That user is not in this server.');

  assertCanActOn({ guild, executorMember, executorIsOwner, user, member });

  if (!member.moderatable) throw new DiscordModerationError('I cannot mute that member. Their highest role is above mine.');

  try {
    await member.timeout(durationSeconds * 1000, auditReason(executorMember, reason));
  } catch (error) {
    throw translate(error, 'Moderate Members');
  }

  await save(clan, 'mute', { executorMember, user, durationSeconds, reason });
}

async function unmute({ clan, guild, executorMember, executorIsOwner, user, reason }) {
  const member = await fetchMember(guild, user.id);

  if (!member) throw new DiscordModerationError('That user is not in this server.');

  assertCanActOn({ guild, executorMember, executorIsOwner, user, member });

  if (!member.moderatable) throw new DiscordModerationError('I cannot change the mute of that member. Their highest role is above mine.');

  try {
    await member.timeout(null, auditReason(executorMember, reason));
  } catch (error) {
    throw translate(error, 'Moderate Members');
  }

  await save(clan, 'unmute', { executorMember, user, reason });
}

module.exports = { DiscordModerationError, MAX_MUTE_SECONDS, fetchMember, assertCanActOn, ban, unban, mute, unmute };
