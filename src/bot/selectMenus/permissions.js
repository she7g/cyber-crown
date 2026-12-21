const { MessageFlags } = require('discord.js');
const permissionsRepo = require('../../database/repositories/permissions');
const { getPermission } = require('../../services/permissions');
const { resolveOwnedClan } = require('../resolveClan');
const { buildPermissionPanel } = require('../panels/permissionPanel');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'perm',

  // The roles and members picked in the menu replace everything granted for the permission.
  async execute(interaction) {
    const [, action, key] = interaction.customId.split(':');
    const permission = getPermission(key);

    if (action !== 'set' || !permission) return deny(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return deny(interaction, error);

    // @everyone and bots cannot be granted anything.
    const roleIds = [...interaction.roles.values()].filter((role) => role.id !== interaction.guildId).map((role) => role.id);
    const userIds = [...interaction.users.values()].filter((user) => !user.bot).map((user) => user.id);

    await permissionsRepo.replaceGrants(clan.id, permission.key, { roleIds, userIds });

    const grants = await permissionsRepo.getGrantsFor(clan.id, [permission.key]);

    return interaction.update(buildPermissionPanel(permission, grants, interaction.guild));
  },
};
