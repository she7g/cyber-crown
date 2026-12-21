const { describeClanResult } = require('../services/globalBan');

const MAX_FIELDS = 24;

// Finds a Discord server by ID, or null when the bot is not in it.
function guildGetter(client) {
  return async (guildId) => client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
}

// One embed field per clan, with what happened there.
function resultFields(results) {
  const fields = results.slice(0, MAX_FIELDS).map((result) => ({
    name: result.clanName.slice(0, 256),
    value: describeClanResult(result).slice(0, 1024),
  }));

  if (results.length > MAX_FIELDS) {
    fields.push({ name: 'And more', value: `${results.length - MAX_FIELDS} more clans were also processed.` });
  }

  return fields;
}

// Who the action was about, for the top of the report.
function describeTarget({ robloxTarget, discordId }) {
  const lines = [];

  if (robloxTarget) lines.push(`Roblox: **${robloxTarget.name}** (${robloxTarget.id})`);
  if (discordId) lines.push(`Discord: <@${discordId}>`);

  return lines.join('\n');
}

module.exports = { guildGetter, resultFields, describeTarget };
