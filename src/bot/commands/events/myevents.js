const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const events = require('../../../services/events');
const { isClanOwner, memberRoleIds } = require('../../permissions');
const { resolveClan } = require('../../resolveClan');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('myevents')
    .setDescription('Shows the event types you can host with /eventschedule.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const { clan, error } = await resolveClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    const types = await events.hostableTypes({
      clan,
      userId: interaction.user.id,
      roleIds: memberRoleIds(interaction.member),
      isOwner: isClanOwner(clan, interaction.user.id),
    });

    if (types.length === 0) {
      return interaction.reply({
        content: 'You cannot host any event type. The clan owner chooses who can host with `/eventtype hosts`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const embed = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle('Events you can host')
      .setDescription(
        types
          .map(
            (type) =>
              `**${type.name}** — ${type.defaultLengthMinutes} min${type.points > 0 ? `, ${type.points} ${clan.pointsLabel} per attendee` : ''}`,
          )
          .join('\n')
          .slice(0, 4000),
      )
      .setFooter({ text: 'Schedule one with /eventschedule.' });

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
