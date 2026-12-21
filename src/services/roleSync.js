const roblox = require('./roblox');
const bindingsRepo = require('../database/repositories/bindings');
const accountLinks = require('../database/repositories/accountLinks');
const blacklistRepo = require('../database/repositories/blacklist');
const medalsRepo = require('../database/repositories/medals');

const MAX_NICKNAME_LENGTH = 32;
const BULK_CONCURRENCY = 3;
const MEMBER_PAGE_SIZE = 1000;
const PROGRESS_EVERY = 10;
const AUDIT_REASON = 'Roblox rank sync';

// Blacklisted people are treated as having this rank. No binding uses it, so every bound role is taken away.
const BLACKLISTED_RANK = { rank: -1, name: 'Blacklisted' };

// The message of a RoleSyncError is safe to show to users.
class RoleSyncError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RoleSyncError';
  }
}

// Works out which bound roles a member must gain or lose for a given Roblox rank.
// Only roles that appear in a binding are ever touched; every other role is left alone. The roles of the medals the member
// holds (medalRoleIds) are wanted too: they are added when missing and never removed, even if a binding uses the same role.
function planRoleChanges(bindings, rank, currentRoleIds, medalRoleIds = []) {
  const wanted = new Set([
    ...bindings.filter((binding) => binding.robloxRank === rank).map((binding) => binding.roleId),
    ...medalRoleIds,
  ]);
  const bound = new Set(bindings.map((binding) => binding.roleId));
  const current = new Set(currentRoleIds);

  return {
    toAdd: [...wanted].filter((roleId) => !current.has(roleId)),
    toRemove: [...bound].filter((roleId) => current.has(roleId) && !wanted.has(roleId)),
  };
}

// Supported placeholders: {username} (Roblox username) and {rank} (Roblox rank name).
function buildNickname(template, { username, rankName }) {
  const nickname = template.replaceAll('{username}', username).replaceAll('{rank}', rankName).trim();

  return nickname.length > MAX_NICKNAME_LENGTH ? `${nickname.slice(0, MAX_NICKNAME_LENGTH - 1)}…` : nickname;
}

// Changes the member's bound roles and nickname. Anything the bot is not allowed to change is reported
// in "skipped" instead of failing the whole update.
async function applyToMember({ member, clan, bindings, link, rank, blacklisted = false, medalRoleIds = [] }) {
  const result = {
    added: [],
    removed: [],
    skipped: [],
    nickname: clan.nicknameTemplate ? 'skipped' : 'disabled',
  };

  if (!member.manageable) {
    result.skipped.push({
      roleId: null,
      reason: 'I cannot manage this member (their highest role is above mine, or they own the server).',
    });
    return result;
  }

  // A blacklisted member gets no roles from the bot, so the roles of medals are not given to them either.
  const { toAdd, toRemove } = planRoleChanges(bindings, rank.rank, [...member.roles.cache.keys()], blacklisted ? [] : medalRoleIds);
  const guildRoles = member.guild.roles.cache;

  const sort = (roleId, target) => {
    const role = guildRoles.get(roleId);

    if (!role) result.skipped.push({ roleId, reason: 'the role no longer exists' });
    else if (role.managed || !role.editable) result.skipped.push({ roleId, reason: 'the role is above my highest role' });
    else target.push(roleId);
  };

  toAdd.forEach((roleId) => sort(roleId, result.added));
  toRemove.forEach((roleId) => sort(roleId, result.removed));

  if (result.added.length > 0 || result.removed.length > 0) {
    const next = new Set(member.roles.cache.keys());
    next.delete(member.guild.id); // the @everyone role is implicit
    result.removed.forEach((roleId) => next.delete(roleId));
    result.added.forEach((roleId) => next.add(roleId));

    await member.roles.set([...next], AUDIT_REASON);
  }

  if (clan.nicknameTemplate && !blacklisted) {
    const nickname = buildNickname(clan.nicknameTemplate, { username: link.robloxUsername, rankName: rank.name });

    if (member.nickname === nickname) {
      result.nickname = 'unchanged';
    } else {
      await member.setNickname(nickname, AUDIT_REASON);
      result.nickname = 'set';
    }
  }

  return result;
}

// Looks up the member's Roblox rank in the clan's group and applies the bindings.
// A blacklisted member gets no roles (the ones the bindings gave are removed) and keeps their nickname.
// medalRoleIds are the roles of the medals the member holds. When they are not given, they are looked up.
async function updateMember({ member, clan, bindings, link, blacklisted = false, medalRoleIds }) {
  const rank = blacklisted ? BLACKLISTED_RANK : await roblox.getGroupRank(link.robloxUserId, clan.robloxGroupId);
  const medalRoles = blacklisted ? [] : (medalRoleIds ?? (await medalsRepo.listActiveRoleIds(clan.id, link.robloxUserId)));
  const result = await applyToMember({ member, clan, bindings, link, rank, blacklisted, medalRoleIds: medalRoles });

  return { ...result, rank, blacklisted };
}

// Takes the roles away from a freshly blacklisted account, if it is linked to someone who is in this server.
// Returns the outcome, or null when there was nobody to update.
async function applyBlacklist({ guild, clan, robloxUserId }) {
  const link = await accountLinks.getLinkByRobloxUserId(robloxUserId);

  if (!link) return null;

  const member = await guild.members.fetch(link.discordId).catch(() => null);

  if (!member) return null;

  await guild.members.fetchMe();

  const bindings = await bindingsRepo.listBindings(clan.id);

  return updateMember({ member, clan, bindings, link, blacklisted: true });
}

// Lists the server's human members, optionally only those who have a given role.
async function fetchMembers(guild, roleId) {
  const members = [];
  let after;

  try {
    for (;;) {
      const page = await guild.members.list({ limit: MEMBER_PAGE_SIZE, after });
      members.push(...page.values());

      if (page.size < MEMBER_PAGE_SIZE) break;
      after = page.lastKey();
    }
  } catch (error) {
    console.error('[bulkupdate] Could not list the members:', error);
    throw new RoleSyncError(
      'I could not list the server members. Make sure the "Server Members Intent" is enabled for the bot in the Discord Developer Portal.',
    );
  }

  return members.filter((member) => !member.user.bot && (!roleId || member.roles.cache.has(roleId)));
}

// Updates every linked member of the server (or only those with "roleId"). onProgress(done, total) is optional.
async function bulkUpdate({ guild, clan, roleId, onProgress }) {
  const bindings = await bindingsRepo.listBindings(clan.id);
  const medalRolesByPlayer = await medalsRepo.listActiveRoleIdsByPlayer(clan.id);

  if (bindings.length === 0 && !clan.nicknameTemplate && medalRolesByPlayer.size === 0) {
    throw new RoleSyncError('This clan has no ranks with roles, nickname template or medals that give roles yet. Set them up with `/rank` and `/medal`.');
  }

  await guild.members.fetchMe();

  const members = await fetchMembers(guild, roleId);
  const links = await accountLinks.getLinksByDiscordIds(members.map((member) => member.id));
  const blacklist = await blacklistRepo.listIds(clan.id);

  const summary = {
    total: members.length,
    notLinked: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    withSkips: 0,
    blacklisted: 0,
    rolesAdded: 0,
    rolesRemoved: 0,
    nicknamesSet: 0,
  };

  const queue = members.filter((member) => {
    if (links.has(member.id)) return true;
    summary.notLinked += 1;
    return false;
  });

  const linkedTotal = queue.length;
  let done = 0;

  async function worker() {
    while (queue.length > 0) {
      const member = queue.shift();

      try {
        const link = links.get(member.id);
        const outcome = await updateMember({
          member,
          clan,
          bindings,
          link,
          blacklisted: blacklist.has(String(link.robloxUserId)),
          medalRoleIds: medalRolesByPlayer.get(String(link.robloxUserId)) ?? [],
        });
        const changed = outcome.added.length > 0 || outcome.removed.length > 0 || outcome.nickname === 'set';

        summary.rolesAdded += outcome.added.length;
        summary.rolesRemoved += outcome.removed.length;
        if (outcome.nickname === 'set') summary.nicknamesSet += 1;
        if (outcome.skipped.length > 0) summary.withSkips += 1;
        if (outcome.blacklisted) summary.blacklisted += 1;
        if (changed) summary.updated += 1;
        else summary.unchanged += 1;
      } catch (error) {
        summary.failed += 1;
        console.error(`[bulkupdate] Could not update member ${member.id}:`, error.message);
      }

      done += 1;
      if (onProgress && done % PROGRESS_EVERY === 0) await onProgress(done, linkedTotal);
    }
  }

  await Promise.all(Array.from({ length: BULK_CONCURRENCY }, worker));

  return summary;
}

// After a rank change in Roblox: gives the linked member, if they are in this server, the roles of the new rank.
// rank is { rank, name } (the Roblox rank number and name). Returns the outcome, or null when there was nobody to update.
async function applyRank({ guild, clan, robloxUserId, rank }) {
  const link = await accountLinks.getLinkByRobloxUserId(robloxUserId);

  if (!link) return null;

  const member = await guild.members.fetch(link.discordId).catch(() => null);

  if (!member) return null;

  await guild.members.fetchMe();

  const bindings = await bindingsRepo.listBindings(clan.id);
  const blacklisted = await blacklistRepo.isBlacklisted(clan.id, robloxUserId);
  const effectiveRank = blacklisted ? BLACKLISTED_RANK : rank;
  const medalRoleIds = blacklisted ? [] : await medalsRepo.listActiveRoleIds(clan.id, robloxUserId);
  const result = await applyToMember({ member, clan, bindings, link, rank: effectiveRank, blacklisted, medalRoleIds });

  return { ...result, rank: effectiveRank, blacklisted };
}

module.exports = { RoleSyncError, planRoleChanges, buildNickname, applyToMember, updateMember, applyBlacklist, applyRank, bulkUpdate };
