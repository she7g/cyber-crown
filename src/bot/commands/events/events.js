const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const events = require('../../../services/events');
const { resolveClan } = require('../../resolveClan');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('events')
    .setDescription('Shows the next events of the clan.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const { clan, error } = await resolveClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    const upcoming = await events.listUpcoming(clan, 10);

    if (upcoming.length === 0) return interaction.reply({ content: 'There are no events scheduled right now.' });

    const embed = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle(`Next events — ${clan.name}`)
      .addFields(
        upcoming.map((event) => {
          const when = Math.floor(event.startsAt.getTime() / 1000);

          return {
            name: event.typeName.slice(0, 256),
            value: `<t:${when}:f> (<t:${when}:R>)\nHost: <@${event.hostDiscordId}> • ${event.lengthMinutes} min\n${event.notes}`.slice(0, 1024),
          };
        }),
      );

    return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
};
