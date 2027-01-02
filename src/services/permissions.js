// Every action a clan owner can hand out. "key" is what is stored in the database.
// "active" is false while no command uses the permission yet.
const PERMISSIONS = [
  { key: 'gameban', active: true, description: 'Ban and unban players in the linked games with /gameban and /gameunban.' },
  { key: 'discordban', active: true, description: 'Ban and unban users in this Discord server with /discordban and /discordunban.' },
  { key: 'globalban', active: true, description: 'Ban and unban across the network with /globalban and /globalunban.' },
  { key: 'gamemute', active: false, description: 'Mute players inside the linked games.' },
  { key: 'mute', active: true, description: 'Mute (timeout) and unmute members with /mute and /unmute.' },
  { key: 'blacklist.add', active: true, description: 'Add a Roblox account to the blacklist with /blacklist add.' },
  { key: 'blacklist.remove', active: true, description: 'Take a Roblox account off the blacklist with /blacklist remove.' },
  { key: 'demote', active: true, description: 'Demote people in the Roblox group with /demote.' },
  { key: 'promote', active: true, description: 'Promote people in the Roblox group with /promote.' },
  { key: 'medal.create', active: true, description: 'Create medals with /medal create.' },
  { key: 'medal.award', active: true, description: 'Award medals to players with /medal award.' },
  { key: 'medal.edit', active: true, description: 'Edit and delete medals with /medal edit and /medal delete.' },
  { key: 'medal.unaward', active: true, description: 'Take medals back from players with /medal unaward.' },
  { key: 'rank.create', active: true, description: 'Create ranks and import them from the Roblox group with /rank.' },
  { key: 'rank.delete', active: true, description: 'Delete ranks with /rank delete.' },
  { key: 'rank.edit', active: true, description: 'Edit ranks, their roles, their order and the nickname template with /rank.' },
  { key: 'punishments.view', active: true, description: 'See the punishment history of a player with /punishments.' },
  { key: 'event.manage', active: true, description: 'Manage event types, hosts and any event with /eventtype and /event.' },
  { key: 'xp.set', active: true, description: "Set a player's XP with /setxp." },
  { key: 'pending.manage', active: true, description: 'Accept and decline join requests of the Roblox group with /pending.' },
  { key: 'clan.manage', active: true, description: 'Change the clan settings with the Modify buttons of /clan info.' },
  { key: 'smartlog.review', active: true, description: 'Release or reject the pending points of the smartlog.' },
  { key: 'smartlog.manage', active: true, description: 'Turn the smartlog on or off and choose its channel with /smartlog config.' },
];

const BY_KEY = new Map(PERMISSIONS.map((permission) => [permission.key, permission]));

function getPermission(key) {
  return BY_KEY.get(key) ?? null;
}

// grants: [{ subjectType: 'role' | 'user' | 'rank', subjectId }]. Allowed when the user, or any of their roles, has a grant.
// Grants to clan ranks need the person's Roblox rank, so they are checked apart (services/rankPermissions.js).
function isAllowed(grants, userId, roleIds) {
  return grants.some((grant) => {
    if (grant.subjectType === 'user') return grant.subjectId === userId;

    return grant.subjectType === 'role' && roleIds.includes(grant.subjectId);
  });
}

// Mentions of the roles and members, and the names of the ranks, that have a permission. rankNames maps a rank ID to the
// name to show; a rank that no longer exists is left out. The fallback is shown when nobody is left.
function describeGrants(grants, empty = 'Owner only', rankNames = new Map()) {
  const parts = grants.flatMap((grant) => {
    if (grant.subjectType === 'role') return [`<@&${grant.subjectId}>`];
    if (grant.subjectType === 'user') return [`<@${grant.subjectId}>`];

    const name = rankNames.get(grant.subjectId);

    return name ? [`**${name}**`] : [];
  });

  if (parts.length === 0) return empty;

  const text = parts.join(' ');

  return text.length > 1000 ? `${text.slice(0, 997)}…` : text;
}

module.exports = { PERMISSIONS, getPermission, isAllowed, describeGrants };
