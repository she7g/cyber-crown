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

  async execute(interaction) {
    const [, action, key] = interaction.customId.split(':');
    const permission = getPermission(key);

    if (action !== 'clear' || !permission) return deny(interaction, 'This button is not valid anymore.');

    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return deny(interaction, error);

    await permissionsRepo.clearGrants(clan.id, permission.key);

    return interaction.update(buildPermissionPanel(permission, [], interaction.guild));
  },
};
