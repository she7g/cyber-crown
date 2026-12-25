const { MessageFlags } = require('discord.js');
const ranksService = require('../../services/ranks');
const { resolveClanWithPermission } = require('../resolveClan');
const { buildRankPanel } = require('../panels/rankPanel');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'rank',

  // The roles picked in the menu replace the roles the rank gives.
  async execute(interaction) {
    const [, action, rankId] = interaction.customId.split(':');

    if (action !== 'roles') return deny(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['rank.edit']);

    if (error) return deny(interaction, error);

    // @everyone and integration roles cannot be handed out by a rank.
    const roleIds = [...interaction.roles.values()]
      .filter((role) => role.id !== interaction.guildId && !role.managed)
      .map((role) => role.id);

    try {
      await ranksService.setRoles(clan, rankId, roleIds);

      const { rank, index, total } = await ranksService.getPanelData(clan, rankId);

      return interaction.update(buildRankPanel(rank, { index, total }, interaction.guild, clan.pointsLabel));
    } catch (caught) {
      if (caught instanceof ranksService.RankError) return deny(interaction, caught.message);
      throw caught;
    }
  },
};
