const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const events = require('../../../services/events');
const eventTime = require('../../../services/eventTime');
const { isClanOwner, memberRoleIds } = require('../../permissions');
const { resolveClan } = require('../../resolveClan');
const { announceEvent } = require('../../eventAnnouncements');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// Options that were not given are null in discord.js, and undefined is what the time functions expect.
function integerOption(interaction, name) {
  return interaction.options.getInteger(name) ?? undefined;
}

// "date": a day and a time on the clock (in the UTC offset given, UTC by default). "in": a while from now.
function startFor(interaction, subcommand) {
  if (subcommand === 'in') {
    return eventTime.startIn({ hours: integerOption(interaction, 'hours'), minutes: integerOption(interaction, 'minutes') });
  }

  return eventTime.buildStart({
    month: integerOption(interaction, 'month'),
    day: integerOption(interaction, 'day'),
    year: integerOption(interaction, 'year'),
    hour: interaction.options.getInteger('hour', true),
    minute: integerOption(interaction, 'minute'),
    meridiem: interaction.options.getString('meridiem', true),
    utcOffset: integerOption(interaction, 'utc_offset'),
  });
}

const eventOption = (option) =>
  option
    .setName('event')
    .setDescription('The event you wish to host. To see all events you can host run /myevents.')
    .setRequired(true)
    .setAutocomplete(true);

const notesOption = (option) =>
  option.setName('notes').setDescription('What people need to know about this event.').setRequired(true).setMaxLength(300);

const lengthOption = (option) =>
  option
    .setName('length')
    .setDescription('How long it lasts, in minutes. Default: the length of the event type.')
    .setMinValue(5)
    .setMaxValue(1440);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('eventschedule')
    .setDescription('Schedules an event you can host.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('date')
        .setDescription('Schedules an event for a date and time.')
        .addStringOption(eventOption)
        .addStringOption(notesOption)
        .addIntegerOption((option) =>
          option.setName('hour').setDescription('Hour of the day, 1 to 12.').setRequired(true).setMinValue(1).setMaxValue(12),
        )
        .addStringOption((option) =>
          option
            .setName('meridiem')
            .setDescription('AM or PM.')
            .setRequired(true)
            .addChoices({ name: 'AM', value: 'AM' }, { name: 'PM', value: 'PM' }),
        )
        .addIntegerOption(lengthOption)
        .addIntegerOption((option) => option.setName('minute').setDescription('Minute, 0 to 59. Default: 0.').setMinValue(0).setMaxValue(59))
        .addIntegerOption((option) => option.setName('month').setDescription('Month, 1 to 12. Default: this month.').setMinValue(1).setMaxValue(12))
        .addIntegerOption((option) => option.setName('day').setDescription('Day of the month. Default: today.').setMinValue(1).setMaxValue(31))
        .addIntegerOption((option) => option.setName('year').setDescription('Year. Default: this year.').setMinValue(2024).setMaxValue(2100))
        .addIntegerOption((option) =>
          option
            .setName('utc_offset')
            .setDescription('Your time zone as hours from UTC, like -3 for Brazil. Default: UTC.')
            .setMinValue(-12)
            .setMaxValue(14),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('in')
        .setDescription('Schedules an event that starts a while from now.')
        .addStringOption(eventOption)
        .addStringOption(notesOption)
        .addIntegerOption((option) => option.setName('hours').setDescription('Hours from now.').setMinValue(0).setMaxValue(72))
        .addIntegerOption((option) => option.setName('minutes').setDescription('Minutes from now.').setMinValue(0).setMaxValue(59))
        .addIntegerOption(lengthOption),
    ),

  // Suggests only the event types the person can host. The chosen value is the event type ID.
  async autocomplete(interaction) {
    const { clan } = await resolveClan(interaction);

    if (!clan) return interaction.respond([]);

    const typed = interaction.options.getFocused().toLowerCase();

    const types = await events.hostableTypes({
      clan,
      userId: interaction.user.id,
      roleIds: memberRoleIds(interaction.member),
      isOwner: isClanOwner(clan, interaction.user.id),
    });

    return interaction.respond(
      types
        .map((type) => ({ name: type.name.slice(0, 100), value: type.id }))
        .filter((choice) => choice.name.toLowerCase().includes(typed))
        .slice(0, 25),
    );
  },

  async execute(interaction) {
    const { clan, error } = await resolveClan(interaction);

    if (error) return reply(interaction, error);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const startsAt = startFor(interaction, interaction.options.getSubcommand());

      const { event } = await events.schedule({
        clan,
        host: {
          discordId: interaction.user.id,
          roleIds: memberRoleIds(interaction.member),
          isOwner: isClanOwner(clan, interaction.user.id),
        },
        typeId: interaction.options.getString('event', true),
        startsAt,
        lengthMinutes: integerOption(interaction, 'length'),
        notes: interaction.options.getString('notes', true),
      });

      const channel = await announceEvent(interaction.client, clan, event);

      return await interaction.editReply({
        content: [
          `**${event.typeName}** is scheduled for <t:${Math.floor(event.startsAt.getTime() / 1000)}:F> (${eventTime.describeUtc(event.startsAt)}).`,
          channel
            ? `It was announced in ${channel}. When it starts, people check in with the button there.`
            : 'Nothing was announced: set a channel with `/clan config announce_channel`, or check that I can post there.',
        ].join('\n'),
      });
    } catch (caught) {
      if (caught instanceof events.EventError || caught instanceof eventTime.EventTimeError) {
        return interaction.editReply({ content: caught.message });
      }

      throw caught;
    }
  },
};
