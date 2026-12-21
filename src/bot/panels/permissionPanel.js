const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MentionableSelectMenuBuilder,
} = require('discord.js');

const MAX_SUBJECTS = 25;

// The message shown by /permissions edit: who holds the permission, a picker for roles and members,
// and a button to clear everything. Picking replaces the whole list.
function buildPermissionPanel(permission, grants, guild) {
  const roleIds = grants
    .filter((grant) => grant.subjectType === 'role' && guild.roles.cache.has(grant.subjectId))
    .map((grant) => grant.subjectId);
  const userIds = grants.filter((grant) => grant.subjectType === 'user').map((grant) => grant.subjectId);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Permission: ${permission.key}`)
    .setDescription(permission.active ? permission.description : `${permission.description}\nNo command uses this permission yet.`)
    .addFields(
      { name: 'Roles', value: roleIds.length > 0 ? roleIds.map((id) => `<@&${id}>`).join(' ') : 'None', inline: true },
      { name: 'Members', value: userIds.length > 0 ? userIds.map((id) => `<@${id}>`).join(' ') : 'None', inline: true },
    )
    .setFooter({ text: `The clan owner always has every permission. Up to ${MAX_SUBJECTS} roles and members.` });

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

  const clear = new ButtonBuilder()
    .setCustomId(`perm:clear:${permission.key}`)
    .setLabel('Clear all')
    .setStyle(ButtonStyle.Danger)
    .setDisabled(grants.length === 0);

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(picker), new ActionRowBuilder().addComponents(clear)],
  };
}

module.exports = { buildPermissionPanel };
