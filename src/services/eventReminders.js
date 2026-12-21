const events = require('./events');
const clansRepo = require('../database/repositories/clans');
const eventsRepo = require('../database/repositories/events');

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// How long before the start the reminder goes out.
const REMINDER_LEAD_MINUTES = 15;
// An event that started longer ago than this (the bot was off) does not get a "started" notice anymore.
const STARTED_WINDOW_MINUTES = 30;
// An event that is still open this long after it should have ended gets a notice to finish or cancel it...
const OVERDUE_AFTER_MINUTES = 60;
// ...unless it ended more than this long ago, so old forgotten events do not all ping their hosts at once.
const OVERDUE_MAX_DAYS = 7;

// Loads what each notice needs. Events or clans that no longer exist are skipped.
async function load(claimed, { withSubscribers = false } = {}) {
  const items = [];

  for (const { id, clanId } of claimed) {
    const event = await eventsRepo.getEvent(clanId, id);
    const clan = await clansRepo.findById(clanId);

    if (!event || !clan) continue;

    items.push({ clan, event, subscriberIds: withSubscribers ? await eventsRepo.listReminders(event.id) : [] });
  }

  return items;
}

// Finds the notices that are due now and marks them as sent, so each one goes out once even if the bot restarts.
// Cancelled and finished events never get notices. Returns { reminders, started, overdue }.
async function collectDue({ now = new Date() } = {}) {
  const at = (offsetMs) => new Date(now.getTime() + offsetMs);

  const reminders = await eventsRepo.claimNotifications('reminded', { after: now, before: at(REMINDER_LEAD_MINUTES * MINUTE_MS) });
  const started = await eventsRepo.claimNotifications('started', { after: at(-STARTED_WINDOW_MINUTES * MINUTE_MS), before: now });
  const overdue = await eventsRepo.claimNotifications('overdue', { after: at(-OVERDUE_MAX_DAYS * DAY_MS), before: at(-OVERDUE_AFTER_MINUTES * MINUTE_MS) });

  return {
    reminders: await load(reminders, { withSubscribers: true }),
    started: await load(started),
    overdue: await load(overdue),
  };
}

// The "Remind me" button: the first press subscribes, the next one unsubscribes. Only before the event starts.
async function toggleReminder({ clan, eventId, discordId, now = new Date() }) {
  const event = await events.getEvent(clan, eventId);

  if (event.status !== 'scheduled') throw new events.EventError(`This event was ${event.status}.`);
  if (now.getTime() >= event.startsAt.getTime()) throw new events.EventError('This event already started.');

  const subscribed = await eventsRepo.toggleReminder(event.id, discordId);

  return { event, subscribed };
}

module.exports = {
  REMINDER_LEAD_MINUTES,
  STARTED_WINDOW_MINUTES,
  OVERDUE_AFTER_MINUTES,
  OVERDUE_MAX_DAYS,
  collectDue,
  toggleReminder,
};
