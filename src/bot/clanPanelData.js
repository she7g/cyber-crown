const roblox = require('../services/roblox');
const clansRepo = require('../database/repositories/clans');
const { buildClanPanel } = require('./panels/clanPanel');

// The panel of /clan info with what it has to look up: the group icon and whether the clan has a Roblox key.
async function renderClanPanel(clan, guild, { canManage, editing } = {}) {
  const [iconUrl, robloxKey] = await Promise.all([roblox.getGroupIcon(clan.robloxGroupId), clansRepo.getRobloxKey(clan.id)]);

  return buildClanPanel(clan, {
    canManage,
    editing,
    iconUrl,
    hasRobloxKey: Boolean(robloxKey),
    channelExists: Boolean(clan.logChannelId && guild.channels.cache.has(clan.logChannelId)),
  });
}

module.exports = { renderClanPanel };
