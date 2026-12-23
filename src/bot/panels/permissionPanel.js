const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MentionableSelectMenuBuilder,
  StringSelectMenuBuilder,
} = require('discord.js');
const { rankLabel } = require('../../services/experience');

const MAX_SUBJECTS = 25;

// The message shown by /permissions edit: who holds the permission, a picker for roles and members, a picker for clan
// ranks, and a button to clear everything. Each picker replaces its own part of the list.
function buildPermissionPanel(permission, grants, guild, ranks) {
  const roleIds = grants
    .filter((grant) => grant.subjectType === 'role' && guild.roles.cache.has(grant.subjectId))
    .map((grant) => grant.subjectId);
  const userIds = grants.filter((grant) => grant.subjectType === 'user').map((grant) => grant.subjectId);
  const grantedRankIds = new Set(grants.filter((grant) => grant.subjectType === 'rank').map((grant) => grant.subjectId));
  const grantedRanks = ranks.filter((rank) => grantedRankIds.has(rank.id));

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Permission: ${permission.key}`)
    .setDescription(permission.active ? permission.description : `${permission.description}\nNo command uses this permission yet.`)
    .addFields(
      { name: 'Roles', value: roleIds.length > 0 ? roleIds.map((id) => `<@&${id}>`).join(' ') : 'None', inline: true },
      { name: 'Members', value: userIds.length > 0 ? userIds.map((id) => `<@${id}>`).join(' ') : 'None', inline: true },
      { name: 'Clan ranks', value: grantedRanks.length > 0 ? grantedRanks.map(rankLabel).join(', ').slice(0, 1024) : 'None', inline: true },
    )
    .setFooter({ text: 'The clan owner always has every permission. A rank counts for whoever has it in the Roblox group (linked with /link).' });

  const picker = new MentionableSelectMenuBuilder()
    .setCustomId(`perm:set:${permission.key}`)
    .setPlaceholder('Select the roles and members who can do this')
    .setMinValues(0)
    .setMaxValues(MAX_SUBJECTS);

  // Pre-select the current ones so the menu shows what is already granted.
  const shownRoles = roleIds.slice(0, MAX_SUBJECTS);
  const shownUsers = userIds.slice(0, MAX_SUBJECTS - shownRoles.length);
  if (shownRoles.length > 0) picker.addDefaultRoles(...shownRoles);
  if (shownUsers.length > 0) picker.addDefaultUsers(...shownUsers);

  const rows = [new ActionRowBuilder().addComponents(picker)];

  // A select menu needs at least one option, so there is none when the clan has no ranks.
  if (ranks.length > 0) {
    const options = ranks.slice(0, MAX_SUBJECTS).map((rank) => ({
      label: rankLabel(rank).slice(0, 100),
      value: rank.id,
      description: rank.robloxRank === null ? 'Not linked to a Roblox rank, so nobody has it' : `Roblox rank ${rank.robloxRank}`,
      default: grantedRankIds.has(rank.id),
    }));

    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`perm:ranks:${permission.key}`)
          .setPlaceholder('Select the clan ranks that can do this')
          .setMinValues(0)
          .setMaxValues(options.length)
          .addOptions(options),
      ),
    );
  }

  const clear = new ButtonBuilder()
    .setCustomId(`perm:clear:${permission.key}`)
    .setLabel('Clear all')
    .setStyle(ButtonStyle.Danger)
    .setDisabled(grants.length === 0);

  rows.push(new ActionRowBuilder().addComponents(clear));

  return { embeds: [embed], components: rows };
}

module.exports = { buildPermissionPanel };
