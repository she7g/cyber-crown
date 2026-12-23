const config = require('../config');
const permissionsRepo = require('../database/repositories/permissions');
const { isAllowed } = require('../services/permissions');
const { holdsGrantedRank } = require('../services/rankPermissions');

// The bot owner is the only person who can create clans and transfer their ownership.
function isBotOwner(userId) {
  return userId === config.discord.ownerId;
}

// Clans created before owners existed have no owner stored, so the bot owner owns them.
function ownerIdOf(clan) {
  return clan.ownerId ?? config.discord.ownerId;
}

function isClanOwner(clan, userId) {
  return userId === ownerIdOf(clan);
}

// Interaction members expose their roles either as a role manager or as a plain list of IDs.
function memberRoleIds(member) {
  if (!member) return [];

  return Array.isArray(member.roles) ? member.roles : [...member.roles.cache.keys()];
}

// The clan owner has every permission. Everyone else needs a grant for their user, one of their roles or their clan rank.
// With several permissions, holding any one of them is enough.
async function hasAnyPermission(interaction, clan, permissions) {
  if (isClanOwner(clan, interaction.user.id)) return true;

  const grants = await permissionsRepo.getGrantsFor(clan.id, permissions);

  if (isAllowed(grants, interaction.user.id, memberRoleIds(interaction.member))) return true;

  // Permissions can also be given to clan ranks. That asks Roblox, so it is only done when nothing else allowed it.
  return holdsGrantedRank({ clan, discordId: interaction.user.id, grants });
}

module.exports = { isBotOwner, ownerIdOf, isClanOwner, memberRoleIds, hasAnyPermission };
