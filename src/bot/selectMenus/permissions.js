const { MessageFlags } = require('discord.js');
const permissionsRepo = require('../../database/repositories/permissions');
const ranksRepo = require('../../database/repositories/ranks');
const { getPermission } = require('../../services/permissions');
const { resolveOwnedClan } = require('../resolveClan');
const { buildPermissionPanel } = require('../panels/permissionPanel');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'perm',

  // The two menus of /permissions edit. "set" replaces the roles and members, "ranks" replaces the clan ranks.
  async execute(interaction) {
    const [, action, key] = interaction.customId.split(':');
    const permission = getPermission(key);

    if (!['set', 'ranks'].includes(action) || !permission) return deny(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return deny(interaction, error);

    const ranks = await ranksRepo.listRanks(clan.id);

    if (action === 'ranks') {
      // A menu that was open for a while can still list a rank that was deleted since.
      const rankIds = interaction.values.filter((id) => ranks.some((rank) => rank.id === id));

      await permissionsRepo.replaceRankGrants(clan.id, permission.key, rankIds);
    } else {
      // @everyone and bots cannot be granted anything.
      const roleIds = [...interaction.roles.values()].filter((role) => role.id !== interaction.guildId).map((role) => role.id);
      const userIds = [...interaction.users.values()].filter((user) => !user.bot).map((user) => user.id);

      await permissionsRepo.replaceGrants(clan.id, permission.key, { roleIds, userIds });
    }

    const grants = await permissionsRepo.getGrantsFor(clan.id, [permission.key]);

    return interaction.update(buildPermissionPanel(permission, grants, interaction.guild, ranks));
  },
};
