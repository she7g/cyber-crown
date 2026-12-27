const { addDebugNote } = require('../debug');

const USERS_API = 'https://users.roblox.com/v1';
const REQUEST_TIMEOUT_MS = 8000;

class RobloxApiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RobloxApiError';
    // The message already says what was called and what Roblox answered, so it is the debug note.
    addDebugNote(`Roblox API: ${message}`);
  }
}

// Returns the parsed JSON body, or null when Roblox answers 404.
// "path" is relative to the users API, or a full https URL. "retries" is how many times to wait and
// try again when Roblox answers 429 (too many requests). Interactive commands use 0 to answer quickly.
async function request(path, options = {}, retries = 0) {
  const url = path.startsWith('https://') ? path : `${USERS_API}${path}`;
  let response;

  try {
    response = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new RobloxApiError(`Could not reach the Roblox API (${path}): ${error.message}`);
  }

  if (response.status === 429 && retries > 0) {
    const waitSeconds = Number(response.headers.get('retry-after')) || 2;
    await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000));
    return request(path, options, retries - 1);
  }

  if (response.status === 404) return null;

  if (!response.ok) {
    throw new RobloxApiError(`Roblox API responded with status ${response.status} (${path}).`);
  }

  return response.json();
}

// Returns { id, name, displayName }, or null when no active account has that username.
async function getUserByUsername(username) {
  const body = await request('/usernames/users', {
    method: 'POST',
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
  });

  const user = body?.data?.[0];
  return user ? { id: user.id, name: user.name, displayName: user.displayName } : null;
}

// Returns { id, name, displayName, description }, or null when the account does not exist.
async function getUserProfile(userId) {
  const user = await request(`/users/${userId}`);

  if (!user) return null;

  return {
    id: user.id,
    name: user.name,
    displayName: user.displayName,
    description: user.description ?? '',
    created: user.created,
  };
}

// Returns a Map of user ID (number) to username. IDs that do not exist are left out.
async function getUsersByIds(userIds) {
  const body = await request('/users', {
    method: 'POST',
    body: JSON.stringify({ userIds, excludeBannedUsers: false }),
  });

  return new Map((body?.data ?? []).map((user) => [user.id, user.name]));
}

// Returns the avatar headshot URL, or null when it is not available. It is only cosmetic, so failures are ignored.
async function getHeadshotUrl(userId) {
  try {
    const response = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png`,
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    );

    if (!response.ok) return null;

    const image = (await response.json()).data?.[0];
    return image?.state === 'Completed' ? image.imageUrl : null;
  } catch {
    return null;
  }
}

// Returns the user's rank in a group as { rank, name }. Users who are not members are rank 0 ("Guest").
async function getGroupRank(userId, groupId) {
  const body = await request(`https://groups.roblox.com/v1/users/${userId}/groups/roles`, {}, 3);
  const membership = body?.data?.find((entry) => String(entry.group.id) === String(groupId));

  return membership ? { rank: membership.role.rank, name: membership.role.name } : { rank: 0, name: 'Guest' };
}

// Returns the ranks of a group as [{ id, rank, name }] sorted by rank, or null when the group does not exist.
// The id is the role ID used to give someone that rank.
async function getGroupRoles(groupId) {
  const body = await request(`https://groups.roblox.com/v1/groups/${groupId}/roles`);

  if (!body) return null;

  return body.roles.map((role) => ({ id: role.id, rank: role.rank, name: role.name })).sort((a, b) => a.rank - b.rank);
}

// Returns { id, name, owner }, where owner is { userId, username } or null when the group has no owner.
// Returns null when the group does not exist (Roblox answers 400 for that, and 404 for some removed groups).
async function getGroup(groupId) {
  let response;

  try {
    response = await fetch(`https://groups.roblox.com/v1/groups/${groupId}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    throw new RobloxApiError(`Could not reach the Roblox API (group ${groupId}): ${error.message}`);
  }

  if (response.status === 400 || response.status === 404) return null;

  if (!response.ok) throw new RobloxApiError(`Roblox API responded with status ${response.status} (group ${groupId}).`);

  const group = await response.json();

  return {
    id: group.id,
    name: group.name,
    owner: group.owner ? { userId: group.owner.userId, username: group.owner.username } : null,
  };
}

// The icon of a group, or null when it is not available. It is only cosmetic, so failures are ignored.
async function getGroupIcon(groupId) {
  try {
    const response = await fetch(`https://thumbnails.roblox.com/v1/groups/icons?groupIds=${groupId}&size=150x150&format=Png`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) return null;

    const image = (await response.json()).data?.[0];

    return image?.state === 'Completed' ? image.imageUrl : null;
  } catch {
    return null;
  }
}

module.exports = {
  RobloxApiError,
  getUserByUsername,
  getUserProfile,
  getUsersByIds,
  getHeadshotUrl,
  getGroupRank,
  getGroupRoles,
  getGroup,
  getGroupIcon,
};
