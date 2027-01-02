const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const roblox = require('../services/roblox');
const points = require('../services/points');
const pointsRepo = require('../database/repositories/points');
const permissionsRepo = require('../database/repositories/permissions');
const { runAutoPromotion } = require('./autoPromotion');

const MAX_LISTED_PLAYERS = 20;
const COLORS = { pending: 0xf1c40f, approved: 0x2ecc71, rejected: 0xe74c3c };
// The "reviewer" of points released without review, when the smartlog of the clan is off.
const SMARTLOG_OFF = 'smartlog-off';

function formatPlayers(entries, names) {
  const lines = entries
    .slice(0, MAX_LISTED_PLAYERS)
    .map((entry) => `${names.get(Number(entry.robloxUserId)) ?? entry.robloxUserId} — +${entry.amount}`);

  if (entries.length > MAX_LISTED_PLAYERS) {
    lines.push(`…and ${entries.length - MAX_LISTED_PLAYERS} more`);
  }

  return lines.join('\n');
}

// The message reviewers see, with the Release and Reject buttons.
function buildReviewMessage(clan, batch, names) {
  const server = batch.jobId ? ` • Server ${batch.jobId.slice(0, 8)}` : '';

  const embed = new EmbedBuilder()
    .setColor(COLORS.pending)
    .setTitle(`Pending ${clan.pointsLabel}`)
    .setDescription(formatPlayers(batch.entries, names))
    .addFields(
      { name: 'Players', value: String(batch.entries.length), inline: true },
      { name: 'Total', value: `${points.totalOf(batch)} ${clan.pointsLabel}`, inline: true },
      { name: 'Reason', value: batch.reason ?? 'Not provided', inline: true },
    )
    .setFooter({ text: `${clan.name} • Batch ${batch.id.slice(0, 8)}${server}` })
    .setTimestamp(batch.submittedAt);

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`points:approve:${batch.id}`).setLabel('Release').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`points:reject:${batch.id}`).setLabel('Reject').setStyle(ButtonStyle.Danger),
  );

  return { embeds: [embed], components: [buttons] };
}

// The roles given smartlog.review, to mention them when there is something to review.
async function reviewerRoleIds(clan) {
  const grants = await permissionsRepo.getGrantsFor(clan.id, ['smartlog.review']);

  return grants.filter((grant) => grant.subjectType === 'role').map((grant) => grant.subjectId);
}

// Announces released points in the clan's announcement channel (if one is set). Never throws.
async function announceApproval(client, clan, batch) {
  if (!clan.announceChannelId) return;

  try {
    const channel = await client.channels.fetch(clan.announceChannelId);

    const embed = new EmbedBuilder()
      .setColor(COLORS.approved)
      .setTitle(`${clan.pointsLabel} released!`)
      .setDescription(`${batch.entries.length} player(s) received a total of ${points.totalOf(batch)} ${clan.pointsLabel}.`)
      .addFields({
        name: 'Released by',
        value: batch.reviewedBy === SMARTLOG_OFF ? 'Automatic (smartlog is off)' : `<@${batch.reviewedBy}>`,
        inline: true,
      })
      .setTimestamp();

    if (batch.reason) embed.addFields({ name: 'Reason', value: batch.reason, inline: true });

    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error(`[points] Could not announce batch ${batch.id}:`, error);
  }
}

// With the smartlog off nobody reviews: the batch is released right away, announced, and can promote.
async function releaseWithoutReview(client, clan, batch) {
  try {
    const released = await points.reviewBatch({ batchId: batch.id, decision: 'approved', reviewerDiscordId: SMARTLOG_OFF });

    await announceApproval(client, clan, released);
    await runAutoPromotion(client, clan, released);
  } catch (error) {
    console.error(`[points] Could not release batch ${batch.id}:`, error);
  }
}

// Handles a new batch of points: posts the review request in the smartlog channel, or releases it when the smartlog is
// off. It never throws: the batch is already saved, and a Discord problem must not break the request from the game.
async function postReviewRequest(client, clan, batch) {
  if (clan.smartlogEnabled === false) return releaseWithoutReview(client, clan, batch);

  if (!clan.reviewChannelId) {
    console.warn(`[points] Clan "${clan.name}" has no smartlog channel. Batch ${batch.id} is waiting without a message.`);
    return;
  }

  try {
    const channel = await client.channels.fetch(clan.reviewChannelId);
    const names = await roblox.getUsersByIds(batch.entries.map((entry) => Number(entry.robloxUserId))).catch(() => new Map());
    const roleIds = await reviewerRoleIds(clan);

    const message = await channel.send({
      ...buildReviewMessage(clan, batch, names),
      content:
        roleIds.length > 0
          ? `${roleIds.map((id) => `<@&${id}>`).join(' ')} there is a new batch of ${clan.pointsLabel} waiting for review.`
          : undefined,
      allowedMentions: { roles: roleIds },
    });

    await pointsRepo.setReviewMessage(batch.id, channel.id, message.id);
  } catch (error) {
    console.error(`[points] Could not post the review request for batch ${batch.id}:`, error);
  }
}

module.exports = { COLORS, postReviewRequest, announceApproval };
