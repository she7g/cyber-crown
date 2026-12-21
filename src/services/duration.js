const UNITS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
const PERMANENT_WORDS = new Set(['perm', 'permanent', 'forever']);
const MAX_SECONDS = 315_576_000_000; // the longest restriction Roblox accepts

// The message of a DurationError is safe to show to users.
class DurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DurationError';
  }
}

// "30m", "12h", "7d", "2w" or "perm". Returns the length in seconds, or null for a permanent restriction.
function parseDuration(text) {
  const value = text.trim().toLowerCase();

  if (PERMANENT_WORDS.has(value)) return null;

  const match = /^(\d+)\s*([smhdw])$/.exec(value);

  if (!match) throw new DurationError('Use a duration like 30m, 12h, 7d, 2w or perm.');

  const seconds = Number(match[1]) * UNITS[match[2]];

  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > MAX_SECONDS) {
    throw new DurationError('That duration is out of range. It must be at least 1 second and at most 10000 years.');
  }

  return seconds;
}

// 90061 -> "1d 1h 1m 1s". null -> "permanent".
function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return 'permanent';

  const parts = [];
  let rest = Number(seconds);

  for (const [label, size] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]]) {
    const amount = Math.floor(rest / size);
    rest -= amount * size;
    if (amount > 0) parts.push(`${amount}${label}`);
  }

  return parts.join(' ') || '0s';
}

module.exports = { DurationError, parseDuration, formatDuration };
