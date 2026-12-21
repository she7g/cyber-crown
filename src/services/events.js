const { isAllowed } = require('./permissions');
const points = require('./points');
const { resolveRobloxTarget } = require('./rankChanges');
const accountLinks = require('../database/repositories/accountLinks');
const blacklistRepo = require('../database/repositories/blacklist');
const typesRepo = require('../database/repositories/eventTypes');
const eventsRepo = require('../database/repositories/events');

const MAX_TYPES_PER_CLAN = 25;
const MAX_NAME_LENGTH = 32;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_NOTES_LENGTH = 300;
const MIN_LENGTH_MINUTES = 5;
const MAX_LENGTH_MINUTES = 1440;
const DEFAULT_LENGTH_MINUTES = 60;
const MAX_POINTS = 1000;
const CHECK_IN_GRACE_MINUTES = 15;
const BATCH_SIZE = 100;
const ID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The message of an EventError is safe to show to users.
class EventError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EventError';
  }
}

// Event and event type options arrive from autocomplete as IDs. Typing free text instead of picking gives something else.
function assertId(id, what) {
  if (!ID_FORMAT.test(id ?? '')) throw new EventError(`Pick ${what} from the list that appears while you type.`);
}

function normalizeName(name) {
  const trimmed = name.trim();

  if (!trimmed) throw new EventError('The name cannot be empty.');
  if (trimmed.length > MAX_NAME_LENGTH) throw new EventError(`The name can have at most ${MAX_NAME_LENGTH} characters.`);

  return trimmed;
}

// "off" (or an empty value) removes the text, which is stored as null.
function normalizeDescription(value) {
  const trimmed = value.trim();

  if (trimmed === '' || trimmed.toLowerCase() === 'off') return null;
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) throw new EventError(`The description can have at most ${MAX_DESCRIPTION_LENGTH} characters.`);

  return trimmed;
}

function assertLength(minutes) {
  if (!Number.isInteger(minutes) || minutes < MIN_LENGTH_MINUTES || minutes > MAX_LENGTH_MINUTES) {
    throw new EventError(`The length must be between ${MIN_LENGTH_MINUTES} and ${MAX_LENGTH_MINUTES} minutes.`);
  }
}

function assertPoints(amount) {
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_POINTS) throw new EventError(`The points must be between 0 and ${MAX_POINTS}.`);
}

function rethrow(error) {
  if (error instanceof typesRepo.DuplicateEventTypeError) throw new EventError(error.message);
  throw error;
}

// ---------- event types ----------

function listTypes(clan) {
  return typesRepo.listTypes(clan.id);
}

async function createType(clan, { name, description, lengthMinutes, points: reward }) {
  const existing = await typesRepo.listTypes(clan.id);

  if (existing.length >= MAX_TYPES_PER_CLAN) throw new EventError(`A clan can have at most ${MAX_TYPES_PER_CLAN} event types.`);

  const length = lengthMinutes ?? DEFAULT_LENGTH_MINUTES;
  const amount = reward ?? 0;

  assertLength(length);
  assertPoints(amount);

  try {
    return await typesRepo.createType(clan.id, {
      name: normalizeName(name),
      description: description == null ? null : normalizeDescription(description),
      defaultLengthMinutes: length,
      points: amount,
    });
  } catch (error) {
    return rethrow(error);
  }
}

// Options that were not given (null or undefined) keep their current value. "off" removes the description.
async function editType(clan, typeId, { name, description, lengthMinutes, points: reward }) {
  assertId(typeId, 'an event type');

  if (lengthMinutes != null) assertLength(lengthMinutes);
  if (reward != null) assertPoints(reward);

  try {
    const type = await typesRepo.updateType(clan.id, typeId, {
      name: name == null ? undefined : normalizeName(name),
      description: description == null ? undefined : normalizeDescription(description),
      defaultLengthMinutes: lengthMinutes ?? undefined,
      points: reward ?? undefined,
    });

    if (!type) throw new EventError('That event type no longer exists.');

    return type;
  } catch (error) {
    return rethrow(error);
  }
}

async function getType(clan, typeId) {
  assertId(typeId, 'an event type');

  const type = await typesRepo.getType(clan.id, typeId);

  if (!type) throw new EventError('That event type no longer exists.');

  return type;
}

async function deleteType(clan, typeId) {
  const type = await getType(clan, typeId);

  if ((await eventsRepo.countScheduledForType(type.id)) > 0) {
    throw new EventError('This event type still has scheduled events. Cancel or finish them first.');
  }

  await typesRepo.deleteType(clan.id, type.id);

  return type;
}

// Replaces who can host the type with the given Discord roles and users.
async function setHosts(clan, typeId, { roleIds, userIds }) {
  const type = await getType(clan, typeId);

  await typesRepo.replaceHosts(type.id, { roleIds, userIds });

  return type;
}

// The event types a person can host. The clan owner can host all of them.
async function hostableTypes({ clan, userId, roleIds, isOwner }) {
  const types = await typesRepo.listTypes(clan.id);

  if (isOwner) return types;

  const grants = await typesRepo.listHostGrants(clan.id);

  return types.filter((type) => isAllowed(grants.filter((grant) => grant.eventTypeId === type.id), userId, roleIds));
}

// ---------- events ----------

async function getEvent(clan, eventId) {
  assertId(eventId, 'an event');

  const event = await eventsRepo.getEvent(clan.id, eventId);

  if (!event) throw new EventError('That event no longer exists.');

  return event;
}

function listUpcoming(clan, limit = 10) {
  return eventsRepo.listScheduled(clan.id, limit);
}

// host = { discordId, roleIds, isOwner }. lengthMinutes is optional (the type's length is used).
async function schedule({ clan, host, typeId, startsAt, lengthMinutes, notes }) {
  const type = await getType(clan, typeId);
  const allowed = await hostableTypes({ clan, userId: host.discordId, roleIds: host.roleIds, isOwner: host.isOwner });

  if (!allowed.some((candidate) => candidate.id === type.id)) {
    throw new EventError(`You cannot host ${type.name}. Run \`/myevents\` to see what you can host.`);
  }

  const length = lengthMinutes ?? type.defaultLengthMinutes;
  const cleanNotes = notes.trim();

  assertLength(length);

  if (!cleanNotes) throw new EventError('The notes cannot be empty.');
  if (cleanNotes.length > MAX_NOTES_LENGTH) throw new EventError(`The notes can have at most ${MAX_NOTES_LENGTH} characters.`);

  const event = await eventsRepo.createEvent({
    clanId: clan.id,
    typeId: type.id,
    hostDiscordId: host.discordId,
    startsAt,
    lengthMinutes: length,
    notes: cleanNotes,
  });

  return { event, type };
}

// The host and anyone who manages events (isManager) can change an event.
function assertCanManage(event, actor) {
  if (event.hostDiscordId !== actor.discordId && !actor.isManager) {
    throw new EventError('Only the host or someone who manages events can do this.');
  }
}

function assertScheduled(event) {
  if (event.status !== 'scheduled') throw new EventError(`This event was already ${event.status}.`);
}

async function cancelEvent({ clan, actor, eventId }) {
  const event = await getEvent(clan, eventId);

  assertCanManage(event, actor);
  assertScheduled(event);

  if (!(await eventsRepo.transition(event.id, 'cancelled'))) throw new EventError('This event was just changed by someone else.');

  return event;
}

// Players check themselves in while the event runs (and a little after it ends).
async function checkIn({ clan, eventId, discordId, now = new Date() }) {
  const event = await getEvent(clan, eventId);

  if (event.status === 'cancelled') throw new EventError('This event was cancelled.');
  if (event.status === 'finished') throw new EventError('This event is over.');

  const startMs = event.startsAt.getTime();
  const endMs = startMs + event.lengthMinutes * 60 * 1000;

  if (now.getTime() < startMs) throw new EventError(`The event has not started yet. Check-in opens at <t:${Math.floor(startMs / 1000)}:t>.`);
  if (now.getTime() > endMs + CHECK_IN_GRACE_MINUTES * 60 * 1000) throw new EventError('Check-in is closed.');

  const link = await accountLinks.getLinkByDiscordId(discordId);

  if (!link) throw new EventError('Link your Roblox account first with `/link start`.');

  if (await blacklistRepo.isBlacklisted(clan.id, link.robloxUserId)) {
    throw new EventError('You cannot check in because your Roblox account is blacklisted.');
  }

  const added = await eventsRepo.addAttendee({
    eventId: event.id,
    robloxUserId: link.robloxUserId,
    username: link.robloxUsername,
    addedBy: 'self',
  });

  return { event, link, alreadyCheckedIn: !added };
}

// The host (or a manager) adds someone who was there but did not check in.
async function addAttendee({ clan, actor, eventId, username, discordUserId }) {
  const event = await getEvent(clan, eventId);

  assertCanManage(event, actor);
  assertScheduled(event);

  const target = await resolveRobloxTarget({ username, discordUserId });

  if (await blacklistRepo.isBlacklisted(clan.id, target.id)) throw new EventError(`${target.name} is blacklisted and cannot attend.`);

  const added = await eventsRepo.addAttendee({ eventId: event.id, robloxUserId: target.id, username: target.name, addedBy: actor.discordId });

  if (!added) throw new EventError(`${target.name} is already in the list.`);

  return { event, target };
}

async function removeAttendee({ clan, actor, eventId, username, discordUserId }) {
  const event = await getEvent(clan, eventId);

  assertCanManage(event, actor);
  assertScheduled(event);

  const target = await resolveRobloxTarget({ username, discordUserId });

  if (!(await eventsRepo.removeAttendee(event.id, target.id))) throw new EventError(`${target.name} is not in the list.`);

  return { event, target };
}

async function attendees(clan, eventId) {
  const event = await getEvent(clan, eventId);

  return { event, attendees: await eventsRepo.listAttendees(event.id) };
}

// Ends the event. When its type gives points, every attendee goes into a PENDING batch of points (100 players per
// batch), which a reviewer must release like any other points from the game. Returns the batches that were created.
async function finishEvent({ clan, actor, eventId, now = new Date() }) {
  const event = await getEvent(clan, eventId);

  assertCanManage(event, actor);
  assertScheduled(event);

  if (now.getTime() < event.startsAt.getTime()) {
    throw new EventError('The event has not started yet. Cancel it instead, or wait for the start.');
  }

  if (!(await eventsRepo.transition(event.id, 'finished'))) throw new EventError('This event was just changed by someone else.');

  const list = await eventsRepo.listAttendees(event.id);
  const batches = [];

  if (event.typePoints > 0 && list.length > 0) {
    for (let start = 0, number = 1; start < list.length; start += BATCH_SIZE, number += 1) {
      const { batch, created } = await points.submitBatch(clan, {
        idempotencyKey: `event-${event.id}-${number}`,
        reason: event.typeName.slice(0, 200),
        entries: list.slice(start, start + BATCH_SIZE).map((attendee) => ({
          robloxUserId: Number(attendee.robloxUserId),
          amount: event.typePoints,
        })),
      });

      if (created) batches.push(batch);
    }
  }

  return { event, attendees: list, batches };
}

module.exports = {
  EventError,
  MAX_LENGTH_MINUTES,
  listTypes,
  createType,
  editType,
  getType,
  deleteType,
  setHosts,
  hostableTypes,
  getEvent,
  listUpcoming,
  schedule,
  cancelEvent,
  checkIn,
  addAttendee,
  removeAttendee,
  attendees,
  finishEvent,
};
