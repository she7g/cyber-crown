const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../../../services/moderation');
const events = require('../../../services/events');
const { describeUtc } = require('../../../services/eventTime');
const { hasAnyPermission } = require('../../permissions');
const { resolveClan } = require('../../resolveClan');
const { updateAnnouncement } = require('../../eventAnnouncements');
const { postReviewRequest } = require('../../pointsReview');

const MAX_LISTED_ATTENDEES = 40;

// The host of an event can always manage it. So can anyone with the event.manage permission, and the clan owner.
async function actorOf(interaction, clan) {
  return { discordId: interaction.user.id, isManager: await hasAnyPermission(interaction, clan, ['event.manage']) };
}

// Who an action is about: a Roblox username or a Discord user who linked their account.
function targetOptions(interaction) {
  const username = interaction.options.getString('username');
  const discordUser = interaction.options.getUser('user');

  return { username: username ? username.trim() : undefined, discordUserId: discordUser ? discordUser.id : undefined };
}

async function cancel(interaction, clan, actor, eventId) {
  const event = await events.cancelEvent({ clan, actor, eventId });

  await updateAnnouncement(interaction.client, clan, event, { status: 'cancelled' });

  return interaction.editReply({ content: `**${event.typeName}** was cancelled.` });
}

async function finish(interaction, clan, actor, eventId) {
  const { event, attendees, batches } = await events.finishEvent({ clan, actor, eventId });

  await updateAnnouncement(interaction.client, clan, event, { status: 'finished', attendeeCount: attendees.length });

  // The points wait for a reviewer, like points that come from the game.
  for (const batch of batches) await postReviewRequest(interaction.client, clan, batch);

  const lines = [`**${event.typeName}** is finished. ${attendees.length} player(s) attended.`];

  if (batches.length > 0) {
    lines.push(
      `Sent for review: ${event.typePoints} ${clan.pointsLabel} per attendee${
        clan.reviewChannelId ? ` in <#${clan.reviewChannelId}>` : '. No review channel is set, so choose one with `/clan config review_channel`'
      }.`,
    );
  } else if (event.typePoints > 0) {
    lines.push('Nobody attended, so no points were sent.');
  }

  return interaction.editReply({ content: lines.join('\n') });
}

async function attendeesList(interaction, clan, actor, eventId) {
  const { event, attendees } = await events.attendees(clan, eventId);

  const lines = attendees
    .slice(0, MAX_LISTED_ATTENDEES)
    .map((attendee) => `• ${attendee.username} — ${attendee.addedBy === 'self' ? 'checked in' : `added by <@${attendee.addedBy}>`}`);

  if (attendees.length > MAX_LISTED_ATTENDEES) lines.push(`…and ${attendees.length - MAX_LISTED_ATTENDEES} more.`);

  return interaction.editReply({
    content: [`**${event.typeName}**: ${attendees.length} attendee(s).`, ...lines].join('\n'),
    allowedMentions: { parse: [] },
  });
}

async function add(interaction, clan, actor, eventId) {
  const { event, target } = await events.addAttendee({ clan, actor, eventId, ...targetOptions(interaction) });

  return interaction.editReply({ content: `**${target.name}** was added to **${event.typeName}**.` });
}

async function remove(interaction, clan, actor, eventId) {
  const { event, target } = await events.removeAttendee({ clan, actor, eventId, ...targetOptions(interaction) });

  return interaction.editReply({ content: `**${target.name}** was removed from **${event.typeName}**.` });
}

const handlers = { cancel, finish, attendees: attendeesList, add, remove };

const eventOption = (option) =>
  option.setName('event').setDescription('The event.').setRequired(true).setAutocomplete(true);
const usernameOption = (option) =>
  option.setName('username').setDescription('Roblox username. Give this or a Discord user.').setMinLength(3).setMaxLength(20);
const userOption = (option) => option.setName('user').setDescription('Or a Discord user who linked their Roblox account.');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('event')
    .setDescription('Manage an event you host: cancel it, finish it and send the attendance for points.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) => subcommand.setName('cancel').setDescription('Cancels an event.').addStringOption(eventOption))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('finish')
        .setDescription('Ends an event that started and sends the attendance for review, if its type gives points.')
        .addStringOption(eventOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('attendees').setDescription('Shows who attended so far.').addStringOption(eventOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('add')
        .setDescription('Adds someone who was there but did not check in.')
        .addStringOption(eventOption)
        .addStringOption(usernameOption)
        .addUserOption(userOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('remove')
        .setDescription('Removes someone from the attendance.')
        .addStringOption(eventOption)
        .addStringOption(usernameOption)
        .addUserOption(userOption),
    ),

  // Suggests the events that are still to happen or to be finished. The chosen value is the event ID.
  async autocomplete(interaction) {
    const { clan } = await resolveClan(interaction);

    if (!clan) return interaction.respond([]);

    const typed = interaction.options.getFocused().toLowerCase();
    const upcoming = await events.listUpcoming(clan, 25);

    return interaction.respond(
      upcoming
        .map((event) => ({ name: `${event.typeName} — ${describeUtc(event.startsAt)}`.slice(0, 100), value: event.id }))
        .filter((choice) => choice.name.toLowerCase().includes(typed)),
    );
  },

  async execute(interaction) {
    const { clan, error } = await resolveClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const actor = await actorOf(interaction, clan);

      return await handlers[interaction.options.getSubcommand()](interaction, clan, actor, interaction.options.getString('event', true));
    } catch (caught) {
      if (caught instanceof events.EventError || caught instanceof moderation.ModerationError) {
        return interaction.editReply({ content: caught.message });
      }

      throw caught;
    }
  },
};
