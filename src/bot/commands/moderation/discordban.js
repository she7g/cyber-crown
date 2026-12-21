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
    .setName('discordban')
    .setDescription('Bans a user from this Discord server.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option.setName('user').setDescription('The user to ban. They do not need to be in the server.').setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('reason').setDescription('Why. Saved in the audit log and in the history.').setMaxLength(400),
    )
    .addIntegerOption((option) =>
      option.setName('delete_days').setDescription('Also delete their messages from the last days (0 to 7).').setMinValue(0).setMaxValue(7),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['discordban']);

    if (error) return reply(interaction, error);

    const user = interaction.options.getUser('user', true);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      await discordModeration.ban({
        clan,
        guild: interaction.guild,
        executorMember: interaction.member,
        executorIsOwner: isClanOwner(clan, interaction.user.id),
        user,
        reason: interaction.options.getString('reason') ?? undefined,
        deleteMessageSeconds: (interaction.options.getInteger('delete_days') ?? 0) * 86400,
      });

      return await interaction.editReply({ content: `**${user.username}** was banned from this server.` });
    } catch (caught) {
      if (caught instanceof discordModeration.DiscordModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
