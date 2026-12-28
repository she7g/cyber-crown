const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const xpChanges = require('../../../services/xpChanges');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');
const { runAutoPromotion } = require('../../autoPromotion');
const { notifyAntiNuke } = require('../../antiNukeAlerts');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content, allowedMentions: { parse: [] } });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setxp')
    .setDescription('Adds, removes or sets the XP of one or more players.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option.setName('users').setDescription('Roblox usernames or Discord mentions, separated by spaces.').setRequired(true).setMaxLength(1000),
    )
    .addStringOption((option) =>
      option
        .setName('action')
        .setDescription('The action you would like to perform.')
        .setRequired(true)
        .addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }, { name: 'set', value: 'set' }),
    )
    .addIntegerOption((option) =>
      option.setName('xp').setDescription('The amount of XP.').setRequired(true).setMinValue(0).setMaxValue(xpChanges.MAX_XP),
    )
    .addStringOption((option) => option.setName('reason').setDescription('Why. Saved in the logs.').setMaxLength(200)),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['xp.set']);

    if (error) return reply(interaction, error);

    // Each player is checked with Roblox, which can take a while.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { targets, invalid } = xpChanges.parseUsers(interaction.options.getString('users', true));

    try {
      const { results, increased, verdict } = await xpChanges.changeMany({
        clan,
        executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
        targets,
        action: interaction.options.getString('action', true),
        amount: interaction.options.getInteger('xp', true),
        reason: interaction.options.getString('reason')?.trim() || undefined,
      });

      if (verdict?.newlySuspended) await notifyAntiNuke(interaction.client, clan, interaction.user.id, verdict.reason);

      // More XP can reach the next rank, so the automatic promotion that follows released points runs too.
      if (increased.length > 0) {
        await runAutoPromotion(interaction.client, clan, { entries: increased.map((robloxUserId) => ({ robloxUserId })) });
      }

      return await reply(interaction, xpChanges.summarize({ results, invalid, pointsLabel: clan.pointsLabel }));
    } catch (caught) {
      if (!(caught instanceof xpChanges.XpChangeError)) throw caught;

      return reply(interaction, invalid.length > 0 ? `${caught.message}\nNot understood: ${invalid.slice(0, 10).join(' ').slice(0, 200)}` : caught.message);
    }
  },
};
