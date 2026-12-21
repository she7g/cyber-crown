// The access grants of an API key. The clan owner chooses them with /apiaccess, and every API route checks one.
const SCOPES = [
  { key: 'points.submit', label: 'Submit Points', description: 'Send points from the game, to be reviewed.' },
  { key: 'points.read', label: 'Read Points', description: "Read a player's approved and pending points." },
  { key: 'blacklist.read', label: 'Read Blacklist', description: 'Check if players are blacklisted.' },
  { key: 'rank.edit', label: 'Edit User Rank', description: "Promote, demote or set a player's rank." },
  { key: 'medal.award', label: 'Award Medals', description: 'Award medals to players.' },
  { key: 'medal.unaward', label: 'Unaward Medals', description: 'Take medals back from players.' },
  { key: 'xp.set', label: 'Set User XP', description: "Set a player's XP (approved points) to an exact value." },
  { key: 'pending.manage', label: 'Manage Pending', description: 'Accept and decline people waiting to join the group.' },
];

// What keys could do before grants existed. New access is always off until the owner turns it on.
const DEFAULT_SCOPES = ['points.submit', 'blacklist.read'];

// Keeps only real grants, once each, in the order of the list above.
function normalizeScopes(values) {
  const wanted = new Set(values);

  return SCOPES.filter((scope) => wanted.has(scope.key)).map((scope) => scope.key);
}

module.exports = { SCOPES, DEFAULT_SCOPES, normalizeScopes };
