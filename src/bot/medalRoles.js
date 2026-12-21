const accountLinks = require('../database/repositories/accountLinks');
const medalsRepo = require('../database/repositories/medals');

const NO_CHANGE = { changed: [], skipped: [], reason: null };

// The Discord member of a player: the account they linked with /link, if it is in the server of the clan.
async function findMember(client, clan, robloxUserId) {
  const guild = clan.discordGuildId ? client.guilds.cache.get(clan.discordGuildId) : null;

  if (!guild) return { reason: 'I am not in the server of this clan' };

  const link = await accountLinks.getLinkByRobloxUserId(robloxUserId);

  if (!link) return { reason: 'they have not linked their Roblox account' };

  const member = await guild.members.fetch(link.discordId).catch(() => null);

  if (!member) return { reason: 'they are not in this server' };

  return { guild, member };
}

// Goes through the roles of a medal and adds or removes them from the member. A role that cannot be changed is reported
// and does not stop the others. Returns { changed, skipped: [{ roleId, why }], reason }.
async function applyRoles({ guild, member, roleIds, action, medal }) {
  const result = { changed: [], skipped: [], reason: null };

  for (const roleId of roleIds) {
    const role = guild.roles.cache.get(roleId);

    if (!role) {
      result.skipped.push({ roleId, why: 'the role does not exist anymore' });
      continue;
    }

    const has = member.roles.cache.has(roleId);

    // Nothing to do when they already have it (to give) or do not have it (to take).
    if (action === 'give' ? has : !has) continue;

    if (!role.editable) {
      result.skipped.push({ roleId, why: 'it is above my highest role, or I lack the Manage Roles permission' });
      continue;
    }

    try {
      if (action === 'give') await member.roles.add(role, `Medal: ${medal.name}`);
      else await member.roles.remove(role, `Medal taken back: ${medal.name}`);

      result.changed.push(roleId);
    } catch (error) {
      console.error(`[medal] Could not ${action} the role ${roleId}:`, error.message);
      result.skipped.push({ roleId, why: 'Discord refused the change' });
    }
  }

  return result;
}

// Gives the roles of the medal to the Discord account of the player. It never throws: the medal is already awarded.
async function giveMedalRoles(client, clan, { robloxUserId, medal }) {
  if (medal.roleIds.length === 0) return NO_CHANGE;

  try {
    const found = await findMember(client, clan, robloxUserId);

    if (found.reason) return { changed: [], skipped: [], reason: found.reason };

    return await applyRoles({ guild: found.guild, member: found.member, roleIds: medal.roleIds, action: 'give', medal });
  } catch (error) {
    console.error('[medal] Could not give the roles of the medal:', error.message);
    return { changed: [], skipped: [], reason: 'something went wrong' };
  }
}

// Takes the roles of the medal back. A role stays when another medal the player still holds gives it too. Call it after
// the medal was taken back. It never throws.
async function takeMedalRoles(client, clan, { robloxUserId, medal }) {
  if (medal.roleIds.length === 0) return NO_CHANGE;

  try {
    const held = await medalsRepo.listForPlayer(clan.id, robloxUserId);
    const stillGiven = new Set(held.flatMap((entry) => entry.roleIds));
    const toTake = medal.roleIds.filter((id) => !stillGiven.has(id));

    if (toTake.length === 0) return NO_CHANGE;

    const found = await findMember(client, clan, robloxUserId);

    if (found.reason) return { changed: [], skipped: [], reason: found.reason };

    return await applyRoles({ guild: found.guild, member: found.member, roleIds: toTake, action: 'take', medal });
  } catch (error) {
    console.error('[medal] Could not take the roles of the medal:', error.message);
    return { changed: [], skipped: [], reason: 'something went wrong' };
  }
}

// What to tell the person who ran the command, as lines of text. action is "give" or "take".
function summarizeRoles(result, action) {
  const done = action === 'give' ? 'given' : 'removed';
  const lines = [];

  if (result.reason) lines.push(`No roles were ${done}: ${result.reason}.`);
  if (result.changed.length > 0) lines.push(`Roles ${done}: ${result.changed.map((id) => `<@&${id}>`).join(' ')}.`);

  for (const skipped of result.skipped) lines.push(`I could not ${action} <@&${skipped.roleId}>: ${skipped.why}.`);

  return lines;
}

module.exports = { giveMedalRoles, takeMedalRoles, summarizeRoles };
