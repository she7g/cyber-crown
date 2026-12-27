const crypto = require('node:crypto');
const links = require('../database/repositories/accountLinks');
const blacklistRepo = require('../database/repositories/blacklist');
const roblox = require('./roblox');
const { isOldEnough } = require('./clanSettings');

const CODE_WORD_COUNT = 5;
const CODE_TTL_MS = 10 * 60 * 1000;
const BLACKLISTED_MESSAGE = 'That Roblox account is blacklisted in this clan, so it cannot be linked here.';

// Plain words survive Roblox's text filter better than random letters and digits.
const WORDS = [
  'apple', 'river', 'cloud', 'stone', 'tiger', 'maple', 'ocean', 'candle', 'garden', 'window',
  'silver', 'forest', 'rocket', 'pepper', 'violin', 'island', 'bridge', 'lemon', 'summit', 'marble',
  'falcon', 'meadow', 'anchor', 'copper', 'harbor', 'jungle', 'lantern', 'orchid', 'pencil', 'quartz',
  'saddle', 'thunder', 'velvet', 'walnut', 'yellow', 'zephyr', 'amber', 'breeze', 'cactus', 'dolphin',
  'ember', 'feather', 'glacier', 'hazel', 'ivory', 'jasmine', 'kettle', 'lotus', 'mango', 'nectar',
  'olive', 'pebble', 'quiver', 'raven', 'sunset', 'tulip', 'umbrella', 'valley', 'willow', 'canyon',
  'desert', 'eagle', 'fabric', 'gravel', 'horizon',
];

// The message of a LinkError is always safe to show to the user.
class LinkError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LinkError';
  }
}

function generateCode() {
  return Array.from({ length: CODE_WORD_COUNT }, () => WORDS[crypto.randomInt(WORDS.length)]).join(' ');
}

// Runs a Roblox API call and turns API failures into a friendly LinkError.
async function withRobloxErrors(callback) {
  try {
    return await callback();
  } catch (error) {
    if (error instanceof roblox.RobloxApiError) {
      console.error('[link]', error.message);
      throw new LinkError('Roblox is not responding right now. Try again in a minute.');
    }
    throw error;
  }
}

// Step 1: look up the Roblox account and hand the user a code to put in their profile description.
async function startLinking(discordId, robloxUsername, { clanId } = {}) {
  if (await links.getLinkByDiscordId(discordId)) {
    throw new LinkError('Your Discord account is already linked. Use `/link remove` first to link a different account.');
  }

  const robloxUser = await withRobloxErrors(() => roblox.getUserByUsername(robloxUsername));

  if (!robloxUser) {
    throw new LinkError(`No Roblox account found with the username "${robloxUsername}".`);
  }

  if (await links.getLinkByRobloxUserId(robloxUser.id)) {
    throw new LinkError(`The Roblox account ${robloxUser.name} is already linked to another Discord account. Ask a staff member for help.`);
  }

  // Inside a clan's server, that clan's blacklist applies. In direct messages there is no clan to check.
  if (clanId && (await blacklistRepo.isBlacklisted(clanId, robloxUser.id))) throw new LinkError(BLACKLISTED_MESSAGE);

  const code = generateCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  await links.saveVerification({
    discordId,
    robloxUserId: robloxUser.id,
    robloxUsername: robloxUser.name,
    code,
    expiresAt,
  });

  return { code, robloxUser, expiresAt };
}

// Step 2: check that the code is in the profile description. Only the profile owner can put it there.
async function confirmLinking(discordId, { clanId, minAccountAgeDays } = {}) {
  const pending = await links.getVerification(discordId);

  if (!pending) {
    throw new LinkError('You have no pending verification. Run `/link start` first.');
  }

  if (pending.expiresAt < new Date()) {
    await links.deleteVerification(discordId);
    throw new LinkError('Your verification code expired. Run `/link start` again.');
  }

  if (clanId && (await blacklistRepo.isBlacklisted(clanId, pending.robloxUserId))) {
    await links.deleteVerification(discordId);
    throw new LinkError(BLACKLISTED_MESSAGE);
  }

  const profile = await withRobloxErrors(() => roblox.getUserProfile(pending.robloxUserId));

  if (!profile) {
    throw new LinkError('That Roblox account no longer exists or is unavailable.');
  }

  // The clan of this server can require accounts to have a minimum age.
  if (!isOldEnough(profile.created, minAccountAgeDays)) {
    throw new LinkError(`This Roblox account is too new for this clan. It must be at least ${minAccountAgeDays} days old.`);
  }

  if (!profile.description.toLowerCase().includes(pending.code)) {
    throw new LinkError(
      `I could not find the code in the description of ${profile.name}. Make sure it is saved on the profile, then run \`/link confirm\` again.`,
    );
  }

  try {
    const link = await links.createLink({
      discordId,
      robloxUserId: profile.id,
      robloxUsername: profile.name,
    });

    await links.deleteVerification(discordId);
    return link;
  } catch (error) {
    if (error instanceof links.LinkConflictError) {
      throw new LinkError('One of these accounts was linked in the meantime. Run `/link status` to check.');
    }
    throw error;
  }
}

function getLink(discordId) {
  return links.getLinkByDiscordId(discordId);
}

function unlink(discordId) {
  return links.removeLink(discordId);
}

module.exports = { LinkError, startLinking, confirmLinking, getLink, unlink };
