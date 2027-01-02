const roblox = require('../services/roblox');
const clansRepo = require('../database/repositories/clans');
const { buildClanPanel } = require('./panels/clanPanel');

// The panel of /clan info with what it has to look up: the group icon, whether the clan has a Roblox key, and which of
// the saved channels and role still exist in the server.
async function renderClanPanel(clan, guild, { canManage, editing } = {}) {
  const [iconUrl, robloxKey] = await Promise.all([roblox.getGroupIcon(clan.robloxGroupId), clansRepo.getRobloxKey(clan.id)]);

  return buildClanPanel(clan, {
    canManage,
    editing,
    iconUrl,
    hasRobloxKey: Boolean(robloxKey),
    exists: {
      channel: Boolean(clan.logChannelId && guild.channels.cache.has(clan.logChannelId)),
      announce: Boolean(clan.announceChannelId && guild.channels.cache.has(clan.announceChannelId)),
      events: Boolean(clan.eventsRoleId && guild.roles.cache.has(clan.eventsRoleId)),
    },
  });
}

module.exports = { renderClanPanel };
