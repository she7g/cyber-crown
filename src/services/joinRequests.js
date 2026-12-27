const moderation = require('./moderation');
const openCloud = require('./openCloud');
const roblox = require('./roblox');
const blacklistRepo = require('../database/repositories/blacklist');
const { isOldEnough } = require('./clanSettings');

// The people waiting to join the group of the clan, one page at a time. Usernames are looked up for convenience:
// when Roblox does not answer, the list still comes with the IDs.
async function listPending({ clan, pageToken }) {
  const apiKey = await moderation.getApiKey(clan);
  const page = await moderation.withRoblox(() => openCloud.listJoinRequests({ apiKey, groupId: clan.robloxGroupId, pageToken }));

  const names =
    page.requests.length > 0 ? await roblox.getUsersByIds(page.requests.map((request) => request.userId)).catch(() => new Map()) : new Map();

  return {
    requests: page.requests.map((request) => ({
      robloxUserId: request.userId,
      username: names.get(request.userId) ?? null,
      requestedAt: request.createTime,
    })),
    nextPageToken: page.nextPageToken,
  };
}

// A blacklisted account is not let into the group.
async function accept({ clan, robloxUserId }) {
  if (await blacklistRepo.isBlacklisted(clan.id, robloxUserId)) {
    throw new moderation.ModerationError('That account is blacklisted in this clan, so it cannot be accepted.');
  }

  if (clan.minAccountAgeDays > 0) {
    const profile = await moderation.withRoblox(() => roblox.getUserProfile(robloxUserId));

    if (!profile || !isOldEnough(profile.created, clan.minAccountAgeDays)) {
      throw new moderation.ModerationError(
        `That account is too new to be accepted: this clan requires at least ${clan.minAccountAgeDays} days.`,
      );
    }
  }

  const apiKey = await moderation.getApiKey(clan);

  await moderation.withRoblox(() => openCloud.acceptJoinRequest({ apiKey, groupId: clan.robloxGroupId, userId: robloxUserId }));
}

async function decline({ clan, robloxUserId }) {
  const apiKey = await moderation.getApiKey(clan);

  await moderation.withRoblox(() => openCloud.declineJoinRequest({ apiKey, groupId: clan.robloxGroupId, userId: robloxUserId }));
}

module.exports = { listPending, accept, decline };
