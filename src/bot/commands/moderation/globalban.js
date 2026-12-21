const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const globalBanService = require('../../../services/globalBan');
const moderation = require('../../../services/moderation');
const { DurationError, formatDuration, parseDuration } = require('../../../services/duration');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');
const { describeTarget, guildGetter, resultFields } = require('../../globalBanReport');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('globalban')
    .setDescription('Bans someone from the games and servers of the clans in your network.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option.setName('duration').setDescription('For example 30m, 12h, 7d, 2w or perm.').setRequired(true).setMaxLength(10),
    )
    .addStringOption((option) =>
      option.setName('private_reason').setDescription('Reason kept in the history. Only moderators see it.').setRequired(true).setMaxLength(1000),
    )
    .addStringOption((option) =>
      option.setName('username').setDescription('Roblox username. Give this, a Discord user, or both.').setMinLength(3).setMaxLength(20),
    )
    .addUserOption((option) => option.setName('user').setDescription('The Discord user to ban.'))
    .addStringOption((option) =>
      option.setName('display_reason').setDescription('Reason shown to the player when they try to join a game.').setMaxLength(400),
    )
    .addBooleanOption((option) =>
      option.setName('exclude_alt_accounts').setDescription('Leave the alt accounts out of the game bans (default: alts are banned too).'),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['globalban']);

    if (error) return reply(interaction, error);

    const username = interaction.options.getString('username');
    const discordUser = interaction.options.getUser('user');

    if (!username && !discordUser) return reply(interaction, 'Give a Roblox username or pick a Discord user.');

    let durationSeconds;

    try {
      durationSeconds = parseDuration(interaction.options.getString('duration', true));
    } catch (caught) {
      if (caught instanceof DurationError) return reply(interaction, caught.message);
      throw caught;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const outcome = await globalBanService.globalBan({
        clan,
        executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
        executorMember: interaction.member,
        executingGuild: interaction.guild,
        getGuild: guildGetter(interaction.client),
        username: username ? username.trim() : undefined,
        discordUserId: discordUser ? discordUser.id : undefined,
        durationSeconds,
        privateReason: interaction.options.getString('private_reason', true),
        displayReason: interaction.options.getString('display_reason') ?? undefined,
        excludeAltAccounts: interaction.options.getBoolean('exclude_alt_accounts') ?? false,
      });

      const description = [
        describeTarget(outcome),
        `Duration: ${formatDuration(durationSeconds)}`,
        durationSeconds === null ? null : 'Discord bans are permanent, so they are only applied to permanent global bans.',
      ]
        .filter(Boolean)
        .join('\n');

      const embed = new EmbedBuilder()
        .setColor(0x992d22)
        .setTitle('Global ban applied')
        .setDescription(description)
        .addFields(resultFields(outcome.results));

      return await interaction.editReply({ embeds: [embed] });
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
