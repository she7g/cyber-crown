const { EmbedBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const points = require('../../services/points');
const pointsRepo = require('../../database/repositories/points');
const clansRepo = require('../../database/repositories/clans');
const { COLORS, announceApproval } = require('../pointsReview');
const { runAutoPromotion } = require('../autoPromotion');

const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function hasRole(member, roleId) {
  if (!member || !roleId) return false;

  // Depending on the cache, member.roles is a list of IDs or a role manager.
  return Array.isArray(member.roles) ? member.roles.includes(roleId) : member.roles.cache.has(roleId);
}

// Administrators and members with the clan's reviewer role can review points.
function canReview(interaction, clan) {
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))
    || hasRole(interaction.member, clan.reviewerRoleId);
}

module.exports = {
  prefix: 'points',

  async execute(interaction) {
    const [, action, batchId] = interaction.customId.split(':');

    if (!['approve', 'reject'].includes(action) || !UUID_FORMAT.test(batchId ?? '')) {
      return deny(interaction, 'This button is not valid anymore.');
    }

    const batch = await pointsRepo.getBatch(batchId);
    const clan = batch ? await clansRepo.findById(batch.clanId) : null;

    if (!batch || !clan) return deny(interaction, 'This batch no longer exists.');
    if (interaction.guildId !== clan.discordGuildId) return deny(interaction, 'This batch belongs to another server.');
    if (!canReview(interaction, clan)) return deny(interaction, 'You are not allowed to review points for this clan.');

    let reviewed;

    try {
      reviewed = await points.reviewBatch({
        batchId,
        decision: action === 'approve' ? 'approved' : 'rejected',
        reviewerDiscordId: interaction.user.id,
      });
    } catch (error) {
      if (error instanceof points.PointsError) return deny(interaction, error.message);
      throw error;
    }

    const approved = reviewed.status === 'approved';

    const embed = EmbedBuilder.from(interaction.message.embeds[0])
      .setColor(approved ? COLORS.approved : COLORS.rejected)
      .setTitle(`${approved ? 'Released' : 'Rejected'} ${clan.pointsLabel}`)
      .addFields({ name: approved ? 'Released by' : 'Rejected by', value: `<@${interaction.user.id}>`, inline: true });

    // Updating the message also removes the buttons, so the batch cannot be reviewed twice.
    await interaction.update({ content: '', embeds: [embed], components: [] });

    if (approved) {
      await announceApproval(interaction.client, clan, reviewed);
      await runAutoPromotion(interaction.client, clan, reviewed);
    }
  },
};
