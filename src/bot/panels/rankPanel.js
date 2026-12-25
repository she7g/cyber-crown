const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  RoleSelectMenuBuilder,
} = require('discord.js');
const { pointsName } = require('../../services/ranks');

const MAX_ROLES = 25;

// The message shown by /rank edit: the rank details, a picker for the roles it gives and buttons to
// change its place in the order. { index, total } say where the rank sits in the list (index starts at 0).
function buildRankPanel(rank, { index, total }, guild, pointsLabel) {
  const roleIds = rank.roleIds.filter((id) => guild.roles.cache.has(id)).slice(0, MAX_ROLES);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Rank: ${rank.name}`)
    .addFields(
      { name: 'Roblox rank ID', value: rank.robloxRank === null ? 'Not linked' : String(rank.robloxRank), inline: true },
      { name: pointsName(pointsLabel), value: String(rank.xp), inline: true },
      { name: 'Prefix', value: rank.prefix ?? 'None', inline: true },
      { name: 'Auto-rank', value: rank.autoRank ? 'Enabled' : 'Disabled', inline: true },
      { name: 'Position', value: `${index + 1} of ${total}`, inline: true },
      { name: 'Roles it gives', value: roleIds.length > 0 ? roleIds.map((id) => `<@&${id}>`).join(' ') : 'None' },
    )
    .setFooter({ text: 'Positions go from the lowest rank to the highest.' });

  const picker = new RoleSelectMenuBuilder()
    .setCustomId(`rank:roles:${rank.id}`)
    .setPlaceholder('Select the Discord roles this rank gives')
    .setMinValues(0)
    .setMaxValues(MAX_ROLES);

  if (roleIds.length > 0) picker.addDefaultRoles(...roleIds);

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`rank:up:${rank.id}`)
      .setLabel('Move up')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(index === 0),
    new ButtonBuilder()
      .setCustomId(`rank:down:${rank.id}`)
      .setLabel('Move down')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(index === total - 1),
  );

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(picker), buttons] };
}

module.exports = { buildRankPanel };
