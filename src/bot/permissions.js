const config = require('../config');
const permissionsRepo = require('../database/repositories/permissions');
const { isAllowed } = require('../services/permissions');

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

// The clan owner has every permission. Everyone else needs a grant for their user or one of their roles.
// With several permissions, holding any one of them is enough.
async function hasAnyPermission(interaction, clan, permissions) {
  if (isClanOwner(clan, interaction.user.id)) return true;

  const grants = await permissionsRepo.getGrantsFor(clan.id, permissions);

  return isAllowed(grants, interaction.user.id, memberRoleIds(interaction.member));
}

module.exports = { isBotOwner, ownerIdOf, isClanOwner, memberRoleIds, hasAnyPermission };
