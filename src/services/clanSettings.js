const MAX_POINTS_NAME = 32;
const MAX_ACCOUNT_AGE_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;
// A custom emoji of a server, like <:coin:123456789012345678>.
const CUSTOM_EMOJI = /^<a?:\w{2,32}:\d{15,25}>$/;
// A normal emoji, including flags and the ones made of several parts (skin tones, joined emoji).
const UNICODE_EMOJI = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]*)$/u;

// The message of a SettingError is safe to show to users.
class SettingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SettingError';
  }
}

function parsePointsName(text) {
  const name = text.trim();

  if (!name) throw new SettingError('The name cannot be empty.');
  if (name.length > MAX_POINTS_NAME) throw new SettingError(`The name can have at most ${MAX_POINTS_NAME} characters.`);

  return name;
}

// An empty text or "off" removes the emoji (null).
function parseEmoji(text) {
  const emoji = text.trim();

  if (emoji === '' || emoji.toLowerCase() === 'off') return null;

  if (!CUSTOM_EMOJI.test(emoji) && !(emoji.length <= 16 && UNICODE_EMOJI.test(emoji))) {
    throw new SettingError('Type one emoji, or `off` to remove it. For an emoji of your server, type it like `<:name:id>`.');
  }

  return emoji;
}

function parseAccountAge(text) {
  const value = text.trim();
  const days = /^\d{1,4}$/.test(value) ? Number(value) : NaN;

  if (!Number.isInteger(days) || days > MAX_ACCOUNT_AGE_DAYS) {
    throw new SettingError(`Type a whole number of days from 0 to ${MAX_ACCOUNT_AGE_DAYS}. 0 turns it off.`);
  }

  return days;
}

// Whether a Roblox account, created at the given date, is at least minDays old. With no minimum, every account is.
// An account whose date is unknown is refused when there is a minimum.
function isOldEnough(created, minDays, now = Date.now()) {
  if (!minDays) return true;

  const createdAt = Date.parse(created);

  return Number.isFinite(createdAt) && now - createdAt >= minDays * DAY_MS;
}

module.exports = { MAX_ACCOUNT_AGE_DAYS, SettingError, parsePointsName, parseEmoji, parseAccountAge, isOldEnough };
