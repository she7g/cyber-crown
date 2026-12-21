const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOUR_MS = 60 * 60 * 1000;
const MIN_LEAD_MS = 60 * 1000;
const MAX_AHEAD_MS = 365 * 24 * HOUR_MS;

// The message of an EventTimeError is safe to show to users.
class EventTimeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EventTimeError';
  }
}

// 12 AM is hour 0 and 12 PM is hour 12.
function to24Hour(hour12, meridiem) {
  const base = hour12 % 12;
  return meridiem === 'PM' ? base + 12 : base;
}

function assertSchedulable(startsAt, now) {
  if (startsAt.getTime() < now.getTime() + MIN_LEAD_MS) {
    throw new EventTimeError('That time is in the past. Pick a time at least a minute from now.');
  }
  if (startsAt.getTime() > now.getTime() + MAX_AHEAD_MS) throw new EventTimeError('Events can be scheduled up to a year ahead.');
}

// Builds the start of an event from the pieces people type. The date is optional (today when left out) and the time
// is on the wall clock of the given UTC offset (UTC by default). Returns a Date.
function buildStart({ month, day, year, hour, minute = 0, meridiem, utcOffset = 0, now = new Date() }) {
  const today = new Date(now.getTime() + utcOffset * HOUR_MS);
  const hour24 = to24Hour(hour, meridiem);

  const attempt = (targetYear) => {
    const targetMonth = month ?? today.getUTCMonth() + 1;
    const targetDay = day ?? today.getUTCDate();
    const wall = new Date(Date.UTC(targetYear, targetMonth - 1, targetDay, hour24, minute));

    // Dates like February 30th roll over to March, which means they do not exist.
    if (wall.getUTCFullYear() !== targetYear || wall.getUTCMonth() !== targetMonth - 1 || wall.getUTCDate() !== targetDay) {
      throw new EventTimeError('That date does not exist.');
    }

    return new Date(wall.getTime() - utcOffset * HOUR_MS);
  };

  let startsAt = attempt(year ?? today.getUTCFullYear());

  // A date typed without a year that already passed this year means next year.
  if (year === undefined && (month !== undefined || day !== undefined) && startsAt.getTime() < now.getTime()) {
    startsAt = attempt(today.getUTCFullYear() + 1);
  }

  assertSchedulable(startsAt, now);

  return startsAt;
}

// An event that starts a number of hours and minutes from now.
function startIn({ hours = 0, minutes = 0, now = new Date() }) {
  const total = hours * 60 + minutes;

  if (total < 1) throw new EventTimeError('Pick at least 1 minute from now.');

  const startsAt = new Date(now.getTime() + total * 60 * 1000);

  assertSchedulable(startsAt, now);

  return startsAt;
}

function ordinal(number) {
  const lastTwo = number % 100;

  if (lastTwo >= 11 && lastTwo <= 13) return `${number}th`;

  switch (number % 10) {
    case 1:
      return `${number}st`;
    case 2:
      return `${number}nd`;
    case 3:
      return `${number}rd`;
    default:
      return `${number}th`;
  }
}

// "Tue, Dec 15th at 14:00 UTC".
function describeUtc(date) {
  const pad = (value) => String(value).padStart(2, '0');

  return `${WEEKDAYS[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${ordinal(date.getUTCDate())} at ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

module.exports = { EventTimeError, to24Hour, buildStart, startIn, describeUtc, ordinal };
