const { MessageFlags } = require('discord.js');
const ranksService = require('../../services/ranks');
const { resolveClanWithPermission } = require('../resolveClan');
const { buildRankPanel } = require('../panels/rankPanel');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'rank',

  async execute(interaction) {
    const [, action, rankId] = interaction.customId.split(':');

    if (action === 'cancel') {
      return interaction.update({ content: 'Cancelled.', embeds: [], components: [] });
    }

    if (!['up', 'down', 'delete'].includes(action)) return deny(interaction, 'This button is not valid anymore.');

    const required = action === 'delete' ? 'rank.delete' : 'rank.edit';
    const { clan, error } = await resolveClanWithPermission(interaction, [required]);

    if (error) return deny(interaction, error);

    try {
      if (action === 'delete') {
        await ranksService.deleteRank(clan, rankId);
        return interaction.update({ content: 'Rank deleted.', embeds: [], components: [] });
      }

      await ranksService.moveRank(clan, rankId, action);

      const { rank, index, total } = await ranksService.getPanelData(clan, rankId);

      return interaction.update(buildRankPanel(rank, { index, total }, interaction.guild, clan.pointsLabel));
    } catch (caught) {
      if (caught instanceof ranksService.RankError) return deny(interaction, caught.message);
      throw caught;
    }
  },
};
