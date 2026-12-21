const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../../../services/moderation');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');
const { autocompleteGames } = require('../../gameAutocomplete');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('gameunban')
    .setDescription('Lifts the ban of a player in a linked game.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option.setName('username').setDescription('Roblox username of the player.').setRequired(true).setMinLength(3).setMaxLength(20),
    )
    .addStringOption((option) =>
      option.setName('reason').setDescription('Why the ban is lifted. Kept in the history.').setMaxLength(1000),
    )
    .addStringOption((option) =>
      option.setName('game').setDescription('The game, if the clan has more than one.').setAutocomplete(true),
    ),

  autocomplete: autocompleteGames,

  async execute(interaction) {
    // Lifting a ban uses the same permission as applying one.
    const { clan, error } = await resolveClanWithPermission(interaction, ['gameban']);

    if (error) return reply(interaction, error);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { target, game } = await moderation.gameUnban({
        clan,
        executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
        username: interaction.options.getString('username', true).trim(),
        reason: interaction.options.getString('reason') ?? undefined,
        universeId: interaction.options.getString('game') ?? undefined,
      });

      return await interaction.editReply({
        content: `**${target.name}** is no longer banned from ${game.name ?? 'the game'} (${game.universeId}).`,
      });
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
