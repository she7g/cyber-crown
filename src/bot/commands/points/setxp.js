const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../../../services/moderation');
const moderationLog = require('../../../services/moderationLog');
const points = require('../../../services/points');
const { resolveRobloxTarget } = require('../../../services/rankChanges');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');
const { runAutoPromotion } = require('../../autoPromotion');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setxp')
    .setDescription("Sets a player's XP (approved points) to an exact value.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((option) =>
      option.setName('xp').setDescription('The new XP of the player.').setRequired(true).setMinValue(0).setMaxValue(1000000),
    )
    .addStringOption((option) =>
      option.setName('username').setDescription('Roblox username. Give this or a Discord user.').setMinLength(3).setMaxLength(20),
    )
    .addUserOption((option) => option.setName('user').setDescription('Or a Discord user who linked their Roblox account.'))
    .addStringOption((option) => option.setName('reason').setDescription('Why. Saved in the logs.').setMaxLength(200)),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['xp.set']);

    if (error) return reply(interaction, error);

    // Checking the player asks Roblox, which can be slow.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const xp = interaction.options.getInteger('xp', true);
    const reason = interaction.options.getString('reason') ?? undefined;
    const username = interaction.options.getString('username');
    const discordUser = interaction.options.getUser('user');

    try {
      const executor = { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) };
      const target = await resolveRobloxTarget({ username: username ? username.trim() : undefined, discordUserId: discordUser ? discordUser.id : undefined });

      // Like the other moderation commands: you cannot change the XP of someone who ranks above you, or your own.
      await moderation.assertCanModerate({ clan, executor, targetRobloxId: target.id });

      const result = await points.setBalance({ clan, robloxUserId: Number(target.id), xp, reason, reviewer: interaction.user.id });

      if (!result.changed) {
        return await reply(interaction, `**${target.name}** already has ${result.current} ${clan.pointsLabel}. Nothing changed.`);
      }

      await moderationLog.record({
        clan,
        actorId: interaction.user.id,
        action: 'xp.set',
        target: `${target.name} (${target.id})`,
        details: `${result.previous} → ${result.current} ${clan.pointsLabel}${reason ? ` • ${reason}` : ''}`,
      });

      // More XP can reach the next rank, so the automatic promotion that follows released points runs too.
      if (result.current > result.previous) {
        await runAutoPromotion(interaction.client, clan, { entries: [{ robloxUserId: Number(target.id) }] });
      }

      return await reply(
        interaction,
        [
          `**${target.name}** now has **${result.current} ${clan.pointsLabel}** (it was ${result.previous}).`,
          result.current > result.previous ? 'If that reached the XP of the next rank, they were promoted automatically.' : null,
        ]
          .filter(Boolean)
          .join('\n'),
      );
    } catch (caught) {
      if (caught instanceof moderation.ModerationError || caught instanceof points.PointsError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
