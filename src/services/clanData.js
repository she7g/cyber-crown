const zlib = require('node:zlib');
const clanDataRepo = require('../database/repositories/clanData');

// Anything whose name looks like a secret is left out of the export: the Roblox API key, the hash of the clan's API key...
const SECRET_NAME = /(api_?key|secret|token|hash|password|encrypted)/i;
// Discord accepts attachments of a few MB. A bigger export is compressed, and if it is still too big it is refused.
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

// The message of a ClanDataError is safe to show to users.
class ClanDataError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ClanDataError';
  }
}

function withoutSecrets(object) {
  return Object.fromEntries(Object.entries(object).filter(([name]) => !SECRET_NAME.test(name)));
}

function slug(name) {
  return (
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'clan'
  );
}

// A copy of all the data of the clan, as a file. Returns { buffer, filename, counts }, where counts is how many rows each
// table has. Accounts linked with /link belong to the people, not to the clan, so they are not part of it.
async function exportClanData({ clan, exportedBy, now = new Date() }) {
  const fetched = await clanDataRepo.fetchTables(clan.id);

  const tables = {};
  const counts = {};

  for (const [name, rows] of Object.entries(fetched)) {
    tables[name] = rows.map(withoutSecrets);
    counts[name] = rows.length;
  }

  const data = {
    exportedAt: now.toISOString(),
    exportedBy,
    note: 'API keys and other secrets are never included. Roblox user IDs and dates are as stored by the bot.',
    clan: withoutSecrets(clan),
    tables,
  };

  let buffer = Buffer.from(JSON.stringify(data));
  let filename = `${slug(clan.name)}-data.json`;

  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    buffer = zlib.gzipSync(buffer);
    filename += '.gz';

    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new ClanDataError('The data of this clan is too big to send as a file here. Ask the bot owner to export it.');
    }
  }

  return { buffer, filename, counts };
}

// The person must type the name of the clan, ignoring capitals and spaces around it.
function confirmationMatches(clan, typed) {
  return String(typed).trim().toLowerCase() === clan.name.trim().toLowerCase();
}

// Deletes the clan and everything that belongs to it. It cannot be undone. A clan that owns a network that still has
// other clans in it is refused, because deleting it would delete the network of those clans too.
async function deleteClanData({ clan, confirmation }) {
  if (!confirmationMatches(clan, confirmation)) {
    throw new ClanDataError('What you typed does not match the name of the clan, so nothing was deleted.');
  }

  const networks = await clanDataRepo.networksOwnedWithOtherMembers(clan.id);

  if (networks.length > 0) {
    throw new ClanDataError(
      `Your clan owns the network ${networks.map((name) => `**${name}**`).join(', ')}, which still has other clans. Deleting it would delete the network for them too. Remove the other clans first (\`/network kick\`), then try again.`,
    );
  }

  if (!(await clanDataRepo.deleteClan(clan.id))) throw new ClanDataError('This clan no longer exists.');
}

module.exports = { ClanDataError, MAX_ATTACHMENT_BYTES, exportClanData, confirmationMatches, deleteClanData };
