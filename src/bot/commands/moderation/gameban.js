const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../../../services/moderation');
const { DurationError, formatDuration, parseDuration } = require('../../../services/duration');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');
const { autocompleteGames } = require('../../gameAutocomplete');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('gameban')
    .setDescription('Bans a player from a linked game (Roblox Ban API).')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option.setName('username').setDescription('Roblox username of the player.').setRequired(true).setMinLength(3).setMaxLength(20),
    )
    .addStringOption((option) =>
      option.setName('duration').setDescription('For example 30m, 12h, 7d, 2w or perm.').setRequired(true).setMaxLength(10),
    )
    .addStringOption((option) =>
      option.setName('private_reason').setDescription('Reason kept in the history. Only moderators see it.').setRequired(true).setMaxLength(1000),
    )
    .addStringOption((option) =>
      option.setName('display_reason').setDescription('Reason shown to the player when they try to join.').setMaxLength(400),
    )
    .addBooleanOption((option) =>
      option.setName('exclude_alt_accounts').setDescription('Leave the alt accounts out of the ban (default: alts are banned too).'),
    )
    .addStringOption((option) =>
      option.setName('game').setDescription('The game, if the clan has more than one.').setAutocomplete(true),
    ),

  autocomplete: autocompleteGames,

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['gameban']);

    if (error) return reply(interaction, error);

    let durationSeconds;

    try {
      durationSeconds = parseDuration(interaction.options.getString('duration', true));
    } catch (caught) {
      if (caught instanceof DurationError) return reply(interaction, caught.message);
      throw caught;
    }

    const displayReason = interaction.options.getString('display_reason');
    const excludeAltAccounts = interaction.options.getBoolean('exclude_alt_accounts') ?? false;
    const privateReason = interaction.options.getString('private_reason', true);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { target, game } = await moderation.gameBan({
        clan,
        executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
        username: interaction.options.getString('username', true).trim(),
        durationSeconds,
        privateReason,
        displayReason,
        excludeAltAccounts,
        universeId: interaction.options.getString('game') ?? undefined,
      });

      const embed = new EmbedBuilder()
        .setColor(0xe74c3c)
        .setTitle('Game ban applied')
        .addFields(
          { name: 'Player', value: `${target.name} (${target.id})`, inline: true },
          { name: 'Game', value: `${game.name ?? 'Game'} (${game.universeId})`, inline: true },
          { name: 'Duration', value: formatDuration(durationSeconds), inline: true },
          { name: 'Alt accounts', value: excludeAltAccounts ? 'Left out of the ban' : 'Banned too', inline: true },
          { name: 'Private reason', value: privateReason },
          { name: 'Shown to the player', value: displayReason ?? 'Nothing' },
        );

      return await interaction.editReply({ embeds: [embed] });
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
