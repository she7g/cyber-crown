const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const globalBanService = require('../../../services/globalBan');
const moderation = require('../../../services/moderation');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');
const { describeTarget, guildGetter, resultFields } = require('../../globalBanReport');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('globalunban')
    .setDescription('Lifts a global ban in the games and servers of the clans in your network.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option.setName('username').setDescription('Roblox username. Give this, a Discord user, or both.').setMinLength(3).setMaxLength(20),
    )
    .addUserOption((option) => option.setName('user').setDescription('The Discord user to unban.'))
    .addStringOption((option) =>
      option.setName('reason').setDescription('Why the ban is lifted. Kept in the history.').setMaxLength(400),
    ),

  async execute(interaction) {
    // Lifting a global ban uses the same permission as applying one.
    const { clan, error } = await resolveClanWithPermission(interaction, ['globalban']);

    if (error) return reply(interaction, error);

    const username = interaction.options.getString('username');
    const discordUser = interaction.options.getUser('user');

    if (!username && !discordUser) return reply(interaction, 'Give a Roblox username or pick a Discord user.');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const outcome = await globalBanService.globalUnban({
        clan,
        executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
        executorMember: interaction.member,
        executingGuild: interaction.guild,
        getGuild: guildGetter(interaction.client),
        username: username ? username.trim() : undefined,
        discordUserId: discordUser ? discordUser.id : undefined,
        privateReason: interaction.options.getString('reason') ?? undefined,
      });

      const embed = new EmbedBuilder()
        .setColor(0x2ecc71)
        .setTitle('Global unban applied')
        .setDescription(describeTarget(outcome))
        .addFields(resultFields(outcome.results));

      return await interaction.editReply({ embeds: [embed] });
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
