const roblox = require('./roblox');
const accountLinks = require('../database/repositories/accountLinks');

// The message of an OwnershipError is safe to show to users.
class OwnershipError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OwnershipError';
  }
}

// Roblox problems become a message that is safe to show. Anything else is a real bug and goes up.
async function askRoblox(request) {
  try {
    return await request();
  } catch (error) {
    if (error instanceof roblox.RobloxApiError) {
      throw new OwnershipError('Roblox did not answer, so I could not check the group. Try again in a minute.');
    }

    throw error;
  }
}

// Checks who may register a Roblox group as a clan. Returns { group, link, note }, where note is something the person
// should be told (or null), and throws an OwnershipError when they may not.
//  - The bot owner is not checked: nothing is asked of Roblox.
//  - Everyone else needs to have linked a Roblox account with /link, and that account must own the group.
//  - A group without an owner cannot be compared with anyone, so being a member of it is what is checked.
async function assertGroupOwner({ groupId, discordId, isBotOwner = false }) {
  if (isBotOwner) {
    return { group: null, link: null, note: 'Ownership of the Roblox group was not checked, because you are the bot owner.' };
  }

  const link = await accountLinks.getLinkByDiscordId(discordId);

  if (!link) throw new OwnershipError('Link your Roblox account first with `/link start`, so I can check that you own the group.');

  const group = await askRoblox(() => roblox.getGroup(groupId));

  if (!group) throw new OwnershipError(`The Roblox group ${groupId} does not exist.`);

  if (!group.owner) {
    const membership = await askRoblox(() => roblox.getGroupRank(link.robloxUserId, groupId));

    if (membership.rank === 0) {
      throw new OwnershipError(
        `The group **${group.name}** has no owner, so only its members can register it. Your linked account **${link.robloxUsername}** is not a member.`,
      );
    }

    return { group, link, note: 'This group has no owner, so I could only check that your linked account is a member of it.' };
  }

  if (String(group.owner.userId) !== String(link.robloxUserId)) {
    throw new OwnershipError(
      `Only the owner of the group can register it. The owner of **${group.name}** is **${group.owner.username}**, and your linked account is **${link.robloxUsername}**.`,
    );
  }

  return { group, link, note: null };
}

module.exports = { OwnershipError, assertGroupOwner };
