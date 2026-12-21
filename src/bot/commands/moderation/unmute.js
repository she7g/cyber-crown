const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const discordModeration = require('../../../services/discordModeration');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Lifts the mute of a member.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) => option.setName('user').setDescription('The member to unmute.').setRequired(true))
    .addStringOption((option) =>
      option.setName('reason').setDescription('Why. Saved in the audit log and in the history.').setMaxLength(400),
    ),

  async execute(interaction) {
    // Lifting a mute uses the same permission as applying one.
    const { clan, error } = await resolveClanWithPermission(interaction, ['mute']);

    if (error) return reply(interaction, error);

    const user = interaction.options.getUser('user', true);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      await discordModeration.unmute({
        clan,
        guild: interaction.guild,
        executorMember: interaction.member,
        executorIsOwner: isClanOwner(clan, interaction.user.id),
        user,
        reason: interaction.options.getString('reason') ?? undefined,
      });

      return await interaction.editReply({ content: `**${user.username}** is no longer muted.` });
    } catch (caught) {
      if (caught instanceof discordModeration.DiscordModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
