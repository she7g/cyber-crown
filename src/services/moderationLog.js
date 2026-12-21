const { EventEmitter } = require('node:events');
const logRepo = require('../database/repositories/moderationLog');
const suspensionsRepo = require('../database/repositories/moderatorSuspensions');

// The bot listens to "logged" to post each entry in the clan's log channel.
const events = new EventEmitter();

// The actor of entries made by Anti-Nuke itself.
const SYSTEM_ACTOR = 'anti-nuke';

// The actor of what a game does through the API key.
const API_ACTOR = 'api';

const ACTION_LABELS = {
  gameban: 'Game ban',
  gameunban: 'Game unban',
  discordban: 'Discord ban',
  discordunban: 'Discord unban',
  mute: 'Mute',
  unmute: 'Unmute',
  globalban: 'Global ban',
  globalunban: 'Global unban',
  'blacklist.add': 'Blacklist add',
  'blacklist.remove': 'Blacklist remove',
  promote: 'Promotion',
  demote: 'Demotion',
  suspend: 'Moderator suspended',
  unsuspend: 'Suspension lifted',
  'xp.set': 'XP set',
  'pending.accept': 'Join request accepted',
  'pending.decline': 'Join request declined',
};

// Actions that count toward the Anti-Nuke limit. They share their name with the permission of the command, so the
// permission check can tell which commands are limited.
const DESTRUCTIVE_ACTIONS = new Set(['gameban', 'discordban', 'globalban', 'mute', 'blacklist.add', 'demote', 'xp.set']);

function isDestructive(action) {
  return DESTRUCTIVE_ACTIONS.has(action);
}

function actionLabel(action) {
  return ACTION_LABELS[action] ?? action;
}

// "<@id>" for people, "Anti-Nuke" for the system and "API key" for what a game did through the API.
function actorLabel(actorId) {
  if (actorId === SYSTEM_ACTOR) return 'Anti-Nuke';
  if (actorId === API_ACTOR) return 'API key';

  return `<@${actorId}>`;
}

// Records something a moderator did. It never throws: the action already happened, so a problem with the log
// must not turn into an error for the moderator.
async function record({ clan, actorId, action, target = null, details = null }) {
  try {
    const entry = await logRepo.insert({
      clanId: clan.id,
      actorDiscordId: actorId,
      action,
      target,
      details,
      destructive: isDestructive(action),
    });

    events.emit('logged', { clan, entry });

    return entry;
  } catch (error) {
    console.error('[modlog] Could not record the action:', error.message);
    return null;
  }
}

// Anti-Nuke. Called before a destructive action: a moderator who already did "limit" of them in the last "window"
// minutes is stopped and suspended. The clan owner is never limited.
// Returns { allowed: true } or { allowed: false, newlySuspended, reason }.
async function checkLimit({ clan, actorId, actorIsOwner }) {
  if (actorIsOwner || !clan.antinukeEnabled) return { allowed: true };

  const since = new Date(Date.now() - clan.antinukeWindowMinutes * 60 * 1000);
  const count = await logRepo.countDestructiveSince(clan.id, actorId, since);

  if (count < clan.antinukeLimit) return { allowed: true };

  const reason = `Tried another destructive action after ${count} in ${clan.antinukeWindowMinutes} minutes (limit ${clan.antinukeLimit}).`;

  const suspension = await suspensionsRepo.suspend({ clanId: clan.id, discordId: actorId, reason, automatic: true, suspendedBy: null });

  if (suspension) {
    await record({ clan, actorId: SYSTEM_ACTOR, action: 'suspend', target: `<@${actorId}>`, details: reason });
  }

  return { allowed: false, newlySuspended: Boolean(suspension), reason };
}

function getSuspension(clanId, discordId) {
  return suspensionsRepo.get(clanId, discordId);
}

function listSuspensions(clan) {
  return suspensionsRepo.list(clan.id);
}

// The clan owner suspends a moderator by hand. Returns the suspension, or null when they were already suspended.
async function suspendModerator({ clan, discordId, reason, suspendedBy }) {
  const suspension = await suspensionsRepo.suspend({ clanId: clan.id, discordId, reason, automatic: false, suspendedBy });

  if (suspension) await record({ clan, actorId: suspendedBy, action: 'suspend', target: `<@${discordId}>`, details: reason });

  return suspension;
}

// Returns true when the person was suspended and can use their permissions again.
async function liftSuspension({ clan, discordId, liftedBy }) {
  const lifted = await suspensionsRepo.lift(clan.id, discordId);

  if (lifted) await record({ clan, actorId: liftedBy, action: 'unsuspend', target: `<@${discordId}>` });

  return lifted;
}

function listLog(clan, { actorId, limit } = {}) {
  return logRepo.list(clan.id, { actorId: actorId ?? null, limit: limit ?? 15 });
}

module.exports = {
  events,
  SYSTEM_ACTOR,
  API_ACTOR,
  isDestructive,
  actionLabel,
  actorLabel,
  record,
  checkLimit,
  getSuspension,
  listSuspensions,
  suspendModerator,
  liftSuspension,
  listLog,
};
