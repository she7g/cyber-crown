const clansRepo = require('../database/repositories/clans');
const moderationLog = require('../services/moderationLog');
const { hasAnyPermission, isClanOwner } = require('./permissions');
const { notifyAntiNuke } = require('./antiNukeAlerts');
const { isReasonMissing } = require('./reasonRequired');

const SUSPENDED_MESSAGE = 'Your moderator permissions are suspended in this clan. Ask the clan owner to lift it.';
const BLOCKED_MESSAGE =
  'Anti-Nuke stopped this action: you reached the limit of destructive actions for now, so your permissions are suspended until the clan owner lifts it.';

// Each server has at most one clan, so the clan always comes from the server where the command was used.
// Returns { clan } or { error } (a message that is safe to show to the user).
async function resolveClan(interaction) {
  const guildClans = await clansRepo.findByGuild(interaction.guildId);

  if (guildClans.length === 0) return { error: 'No clan is registered in this server.' };
  if (guildClans.length > 1) {
    return { error: 'This server has more than one clan, which is not supported. Ask the bot owner to remove the extra one.' };
  }

  return { clan: guildClans[0] };
}

// Same as resolveClan, but it only succeeds for the owner of the clan.
async function resolveOwnedClan(interaction) {
  const result = await resolveClan(interaction);

  if (result.error) return result;
  if (!isClanOwner(result.clan, interaction.user.id)) return { error: 'Only the clan owner can use this command.' };

  return result;
}

// Same as resolveClan, but it only succeeds for people who hold one of the given permissions (the clan owner always
// does). Permissions are granted with /permissions. Suspended moderators are refused, and commands that only use
// destructive permissions (bans, mutes, blacklist add, demote) go through the Anti-Nuke limit.
async function resolveClanWithPermission(interaction, permissions) {
  const result = await resolveClan(interaction);

  if (result.error) return result;

  const { clan } = result;

  if (!(await hasAnyPermission(interaction, clan, permissions))) {
    const needed = permissions.map((permission) => `\`${permission}\``).join(' or ');
    return { error: `You do not have permission to use this. Required: ${needed}.` };
  }

  if (clan.reasonRequired && isReasonMissing(interaction)) {
    return { error: 'This clan requires a reason. Fill the `reason` option and try again.' };
  }

  if (isClanOwner(clan, interaction.user.id)) return result;

  if (await moderationLog.getSuspension(clan.id, interaction.user.id)) return { error: SUSPENDED_MESSAGE };

  if (permissions.every((permission) => moderationLog.isDestructive(permission))) {
    const verdict = await moderationLog.checkLimit({ clan, actorId: interaction.user.id, actorIsOwner: false });

    if (!verdict.allowed) {
      if (verdict.newlySuspended) await notifyAntiNuke(interaction.client, clan, interaction.user.id, verdict.reason);

      return { error: BLOCKED_MESSAGE };
    }
  }

  return result;
}

module.exports = { resolveClan, resolveOwnedClan, resolveClanWithPermission };
