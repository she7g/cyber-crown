const crypto = require('node:crypto');

// Key format: clk_<8 hex prefix>_<64 hex secret>. The prefix is stored in clear text to find the clan.
const KEY_FORMAT = /^clk_([0-9a-f]{8})_([0-9a-f]{64})$/;

// Keys are long random strings, so a fast hash (SHA-256) is enough. Slow password hashes are not needed.
function hashApiKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

// Generates a new API key. The full key is shown to the user once; only the prefix and hash are stored.
function generateApiKey() {
  const prefix = crypto.randomBytes(4).toString('hex');
  const secret = crypto.randomBytes(32).toString('hex');
  const key = `clk_${prefix}_${secret}`;

  return { key, prefix, hash: hashApiKey(key) };
}

// Returns { prefix } or null when the value is not a well-formed API key.
function parseApiKey(key) {
  const match = typeof key === 'string' ? KEY_FORMAT.exec(key) : null;
  return match ? { prefix: match[1] } : null;
}

function verifyApiKey(key, storedHash) {
  if (!storedHash) return false;

  const actual = Buffer.from(hashApiKey(key), 'hex');
  const expected = Buffer.from(storedHash, 'hex');

  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

module.exports = { generateApiKey, parseApiKey, verifyApiKey };
