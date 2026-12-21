const roblox = require('./roblox');
const secrets = require('./secrets');
const openCloud = require('./openCloud');
const moderationLog = require('./moderationLog');
const { formatDuration } = require('./duration');
const accountLinks = require('../database/repositories/accountLinks');
const clansRepo = require('../database/repositories/clans');
const universesRepo = require('../database/repositories/universes');
const punishmentsRepo = require('../database/repositories/punishments');
const networksRepo = require('../database/repositories/networks');

// The message of a ModerationError is safe to show to users.
class ModerationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ModerationError';
  }
}

// Runs a Roblox call and turns API failures into a friendly ModerationError.
async function withRoblox(callback) {
  try {
    return await callback();
  } catch (error) {
    if (error instanceof roblox.RobloxApiError) {
      console.error('[moderation]', error.message);
      throw new ModerationError('Roblox is not responding right now. Try again in a minute.');
    }
    if (error instanceof openCloud.OpenCloudError) throw new ModerationError(error.message);
    throw error;
  }
}

async function lookupTarget(username) {
  const target = await withRoblox(() => roblox.getUserByUsername(username));

  if (!target) throw new ModerationError(`No Roblox account found with the username "${username}".`);

  return target;
}

// Moderators can only act on players ranked below them. The clan owner can act on anyone, except themselves.
// executor = { discordId, isOwner }.
async function assertCanModerate({ clan, executor, targetRobloxId }) {
  const link = await accountLinks.getLinkByDiscordId(executor.discordId);

  if (link && String(link.robloxUserId) === String(targetRobloxId)) throw new ModerationError('You cannot moderate yourself.');

  if (executor.isOwner) return { mine: null, theirs: null };

  if (!link) throw new ModerationError('Link your Roblox account with `/link start` so I can check your rank.');

  const [mine, theirs] = await withRoblox(() =>
    Promise.all([
      roblox.getGroupRank(link.robloxUserId, clan.robloxGroupId),
      roblox.getGroupRank(targetRobloxId, clan.robloxGroupId),
    ]),
  );

  if (mine.rank <= theirs.rank) {
    throw new ModerationError(`You can only act on players ranked below you (you are ${mine.name}, they are ${theirs.name}).`);
  }

  return { mine, theirs };
}

// Picks the game: the one requested, or the only one linked to the clan.
async function resolveGame(clan, requestedUniverseId) {
  const games = await universesRepo.listUniverses(clan.id);

  if (games.length === 0) throw new ModerationError('No game is linked to this clan. The owner adds one with `/roblox games add`.');

  if (requestedUniverseId) {
    const game = games.find((candidate) => String(candidate.universeId) === String(requestedUniverseId));

    if (!game) throw new ModerationError('That game is not linked to this clan.');

    return game;
  }

  if (games.length > 1) throw new ModerationError('This clan has more than one game. Pick one with the `game` option.');

  return games[0];
}

async function getApiKey(clan) {
  const encrypted = await clansRepo.getRobloxKey(clan.id);

  if (!encrypted) throw new ModerationError('This clan has no Roblox API key. The owner sets it with `/roblox key`.');

  try {
    return secrets.decrypt(encrypted);
  } catch (error) {
    if (error instanceof secrets.SecretsError) throw new ModerationError(error.message);
    throw error;
  }
}

// Bans a player from one game. The options match the Roblox Ban API.
// durationSeconds = null is permanent. excludeAltAccounts = true leaves the alt accounts out.
async function gameBan({ clan, executor, username, durationSeconds, privateReason, displayReason, excludeAltAccounts, universeId }) {
  const target = await lookupTarget(username);

  await assertCanModerate({ clan, executor, targetRobloxId: target.id });

  const game = await resolveGame(clan, universeId);
  const apiKey = await getApiKey(clan);

  await withRoblox(() =>
    openCloud.setGameJoinRestriction({
      apiKey,
      universeId: game.universeId,
      userId: target.id,
      active: true,
      durationSeconds,
      privateReason,
      displayReason,
      excludeAltAccounts,
    }),
  );

  await moderationLog.record({
    clan,
    actorId: executor.discordId,
    action: 'gameban',
    target: `${target.name} (${target.id})`,
    details: `${formatDuration(durationSeconds)} • ${privateReason}`,
  });

  await punishmentsRepo.record({
    clanId: clan.id,
    type: 'gameban',
    targetRobloxId: target.id,
    targetUsername: target.name,
    moderatorDiscordId: executor.discordId,
    universeId: game.universeId,
    durationSeconds,
    privateReason,
    displayReason: displayReason ?? null,
    excludeAltAccounts: Boolean(excludeAltAccounts),
  });

  return { target, game };
}

async function gameUnban({ clan, executor, username, reason, universeId }) {
  const target = await lookupTarget(username);

  await assertCanModerate({ clan, executor, targetRobloxId: target.id });

  const game = await resolveGame(clan, universeId);
  const apiKey = await getApiKey(clan);

  await withRoblox(() =>
    openCloud.setGameJoinRestriction({ apiKey, universeId: game.universeId, userId: target.id, active: false }),
  );

  await moderationLog.record({
    clan,
    actorId: executor.discordId,
    action: 'gameunban',
    target: `${target.name} (${target.id})`,
    details: reason ?? null,
  });

  await punishmentsRepo.record({
    clanId: clan.id,
    type: 'gameunban',
    targetRobloxId: target.id,
    targetUsername: target.name,
    moderatorDiscordId: executor.discordId,
    universeId: game.universeId,
    privateReason: reason ?? null,
  });

  return { target, game };
}

// The punishment history of a person, newest first. Give a Roblox username or a Discord user. When the person
// is linked, entries recorded under either account are included.
async function history({ clan, username, discordUser, limit = 10 }) {
  let robloxId = null;
  let discordId = null;
  let name;

  if (discordUser) {
    const link = await accountLinks.getLinkByDiscordId(discordUser.id);

    discordId = discordUser.id;
    robloxId = link ? link.robloxUserId : null;
    name = link ? link.robloxUsername : discordUser.username;
  } else {
    const target = await lookupTarget(username);
    const link = await accountLinks.getLinkByRobloxUserId(target.id);

    robloxId = target.id;
    discordId = link ? link.discordId : null;
    name = target.name;
  }

  // Clans that share their history in a network show each other's entries.
  const clanIds = await networksRepo.linkedClanIds(clan.id, 'history');
  const entries = await punishmentsRepo.listForTarget(clanIds, { robloxId, discordId }, limit);

  return { name, entries };
}

module.exports = { ModerationError, withRoblox, lookupTarget, assertCanModerate, resolveGame, getApiKey, gameBan, gameUnban, history };
