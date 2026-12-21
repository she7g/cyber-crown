const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const discordModeration = require('../../../services/discordModeration');
const { DurationError, formatDuration, parseDuration } = require('../../../services/duration');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Mutes a member for a while (a Discord timeout, 28 days at most).')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) => option.setName('user').setDescription('The member to mute.').setRequired(true))
    .addStringOption((option) =>
      option.setName('duration').setDescription('For example 30m, 12h, 7d or 2w.').setRequired(true).setMaxLength(10),
    )
    .addStringOption((option) =>
      option.setName('reason').setDescription('Why. Saved in the audit log and in the history.').setMaxLength(400),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['mute']);

    if (error) return reply(interaction, error);

    let durationSeconds;

    try {
      durationSeconds = parseDuration(interaction.options.getString('duration', true));
    } catch (caught) {
      if (caught instanceof DurationError) return reply(interaction, caught.message);
      throw caught;
    }

    const user = interaction.options.getUser('user', true);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      await discordModeration.mute({
        clan,
        guild: interaction.guild,
        executorMember: interaction.member,
        executorIsOwner: isClanOwner(clan, interaction.user.id),
        user,
        durationSeconds,
        reason: interaction.options.getString('reason') ?? undefined,
      });

      return await interaction.editReply({ content: `**${user.username}** is muted for ${formatDuration(durationSeconds)}.` });
    } catch (caught) {
      if (caught instanceof discordModeration.DiscordModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
