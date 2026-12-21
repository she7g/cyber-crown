const { addDebugNote } = require('../debug');

const BASE_URL = 'https://apis.roblox.com/cloud/v2';
const REQUEST_TIMEOUT_MS = 10000;
const JOIN_REQUESTS_PAGE_SIZE = 20;

// The message of an OpenCloudError is safe to show to users.
class OpenCloudError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'OpenCloudError';
    this.status = status;
  }
}

// What a 403 and a 404 mean depends on what was being done.
const MESSAGES = {
  restrictions: {
    403: 'The API key is not allowed to do this. It needs the user restrictions (write) permission, and this game must be added to the key.',
    404: 'Roblox did not find that game or player. Check the universe ID of the game.',
  },
  group: {
    403: 'The API key cannot change ranks in this group. It needs the group (write) permission, and it must belong to a group member who can manage lower ranks. Nobody can change their own rank.',
    404: 'Roblox did not find that member in the group, or the rank does not exist anymore.',
  },
  joinRequests: {
    403: 'The API key cannot manage join requests in this group. It needs the group read and write permissions, and it must belong to a group member who can accept requests.',
    404: 'Roblox did not find that join request. The player may have cancelled it, or it was already accepted or declined.',
  },
};

// Roblox does not let API keys created under a group use the group endpoints (ranks and join requests): only keys created
// under a user account work there. The answer is a 401, or a message saying the authorization method is unsupported.
const USER_KEY_HINT =
  'Ranks and join requests only work with an API key created under a user account, with the group:read and group:write permissions. Keys created under a group are not accepted by Roblox for them.';

function explain(status, detail, topic) {
  if (/unsupported authorization/i.test(detail)) {
    return `Roblox does not accept this kind of API key here. ${USER_KEY_HINT} The clan owner can set a new key with \`/roblox key\`.`;
  }

  switch (status) {
    case 401:
      if (topic === 'group' || topic === 'joinRequests') {
        return `Roblox rejected the API key. ${USER_KEY_HINT} The clan owner can set a new key with \`/roblox key\`.`;
      }

      return 'Roblox rejected the API key. The clan owner can set a new one with `/roblox key`.';
    case 403:
    case 404:
      return MESSAGES[topic][status];
    case 429:
      return 'Roblox is limiting requests right now. Try again in a minute.';
    case 400:
      return detail ? `Roblox refused the request: ${detail}` : 'Roblox refused the request.';
    default:
      return `Roblox answered with an error (${status}).`;
  }
}

// The permission (scope) each kind of call needs, from the Roblox documentation. It goes into the debug notes of a failure.
const SCOPE_NEEDED = { 'joinRequests GET': 'group:read', 'joinRequests POST': 'group:write', 'group PATCH': 'group:write' };

// One request to Open Cloud. A body is sent as JSON. The answer can be empty (accepting a request answers with nothing).
async function call({ method, apiKey, path, body, topic }) {
  const needs = SCOPE_NEEDED[`${topic} ${method}`];
  const what = `Open Cloud ${method} ${path}${needs ? ` (needs the scope ${needs})` : ''}`;
  let response;

  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-api-key': apiKey },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    addDebugNote(`${what} -> no answer: ${error.message}`);
    throw new OpenCloudError('Roblox did not answer in time. Try again in a minute.');
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    const failure = (() => {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    })();
    const detail = typeof failure?.message === 'string' ? failure.message.slice(0, 200) : '';

    addDebugNote(`${what} -> ${response.status} ${raw.slice(0, 350) || '(empty answer)'}`);

    throw new OpenCloudError(explain(response.status, detail, topic), response.status);
  }

  return response.json().catch(() => ({}));
}

function patch(options) {
  return call({ method: 'PATCH', ...options });
}

// Bans (active = true) or unbans (active = false) a player in one game, with the Ban API (user restrictions).
// A null durationSeconds is a permanent ban. excludeAltAccounts = true leaves the alt accounts out of the ban.
function setGameJoinRestriction({ apiKey, universeId, userId, active, durationSeconds, privateReason, displayReason, excludeAltAccounts }) {
  const restriction = { active };

  if (active) {
    if (durationSeconds !== null && durationSeconds !== undefined) restriction.duration = `${durationSeconds}s`;
    restriction.privateReason = privateReason;
    if (displayReason) restriction.displayReason = displayReason;
    restriction.excludeAltAccounts = Boolean(excludeAltAccounts);
  }

  return patch({
    apiKey,
    path: `/universes/${universeId}/user-restrictions/${userId}?updateMask=gameJoinRestriction`,
    body: { gameJoinRestriction: restriction },
    topic: 'restrictions',
  });
}

// Gives a group member another rank (promotion or demotion). The role is the ID of the Roblox group rank.
// Roblox does not allow the Guest and Owner ranks here, and the key cannot change its own owner's rank.
function setGroupRole({ apiKey, groupId, userId, roleId }) {
  return patch({
    apiKey,
    path: `/groups/${groupId}/memberships/${userId}`,
    body: { role: `groups/${groupId}/roles/${roleId}` },
    topic: 'group',
  });
}

// One page of the people waiting to join the group (needs the group read permission).
// Returns { requests: [{ userId, createTime }], nextPageToken }, where nextPageToken is null on the last page.
async function listJoinRequests({ apiKey, groupId, pageToken }) {
  const query = `maxPageSize=${JOIN_REQUESTS_PAGE_SIZE}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
  const body = await call({ method: 'GET', apiKey, path: `/groups/${groupId}/join-requests?${query}`, topic: 'joinRequests' });

  const requests = (body.groupJoinRequests ?? [])
    .map((item) => ({ userId: Number(String(item.user).split('/').pop()), createTime: item.createTime }))
    .filter((item) => Number.isSafeInteger(item.userId) && item.userId > 0);

  return { requests, nextPageToken: body.nextPageToken || null };
}

// The ID of a join request is the ID of the user who asked to join.
function answerJoinRequest(action, { apiKey, groupId, userId }) {
  return call({ method: 'POST', apiKey, path: `/groups/${groupId}/join-requests/${userId}:${action}`, body: {}, topic: 'joinRequests' });
}

function acceptJoinRequest(options) {
  return answerJoinRequest('accept', options);
}

function declineJoinRequest(options) {
  return answerJoinRequest('decline', options);
}

module.exports = { OpenCloudError, setGameJoinRestriction, setGroupRole, listJoinRequests, acceptJoinRequest, declineJoinRequest };
