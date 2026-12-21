const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const eventsRepo = require('../database/repositories/events');
const { describeUtc } = require('../services/eventTime');

function unix(date) {
  return Math.floor(date.getTime() / 1000);
}

const STATUS_STYLES = {
  scheduled: { color: 0x3498db, suffix: '' },
  finished: { color: 0x2ecc71, suffix: ' (finished)' },
  cancelled: { color: 0x95a5a6, suffix: ' (cancelled)' },
};

// The announcement of an event. Only a scheduled event has the Check in button.
function buildEventMessage(event, clan, { status = 'scheduled', attendeeCount = 0 } = {}) {
  const style = STATUS_STYLES[status];

  const embed = new EmbedBuilder()
    .setColor(style.color)
    .setTitle(`${event.typeName}${style.suffix}`)
    .addFields(
      { name: 'Host', value: `<@${event.hostDiscordId}>`, inline: true },
      { name: 'When', value: `<t:${unix(event.startsAt)}:F>\n<t:${unix(event.startsAt)}:R>`, inline: true },
      { name: 'Length', value: `${event.lengthMinutes} minutes`, inline: true },
      { name: 'Notes', value: event.notes },
    )
    .setFooter({ text: `${describeUtc(event.startsAt)} • ${clan.name}` });

  if (event.typePoints > 0 && status === 'scheduled') {
    embed.addFields({ name: 'Reward', value: `${event.typePoints} ${clan.pointsLabel} for attending (released after a review)` });
  }

  if (status === 'finished') embed.addFields({ name: 'Attended', value: String(attendeeCount), inline: true });

  const components =
    status === 'scheduled'
      ? [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`event:checkin:${event.id}`).setLabel('Check in').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`event:remind:${event.id}`).setLabel('Remind me').setStyle(ButtonStyle.Secondary),
          ),
        ]
      : [];

  return { embeds: [embed], components };
}

// Posts the announcement in the clan's announcement channel and remembers where it is. Returns the channel, or null when
// there is no channel or the post failed. It never throws: the event is already scheduled.
async function announceEvent(client, clan, event) {
  if (!clan.announceChannelId) return null;

  try {
    const channel = await client.channels.fetch(clan.announceChannelId);
    const message = await channel.send({ ...buildEventMessage(event, clan), allowedMentions: { parse: [] } });

    await eventsRepo.setMessage(event.id, channel.id, message.id);

    return channel;
  } catch (error) {
    console.error(`[events] Could not announce the event of ${clan.name}:`, error.message);
    return null;
  }
}

// Rewrites the announcement when the event ends or is cancelled, which also removes the button. It never throws.
async function updateAnnouncement(client, clan, event, state) {
  if (!event.channelId || !event.messageId) return;

  try {
    const channel = await client.channels.fetch(event.channelId);
    const message = await channel.messages.fetch(event.messageId);

    await message.edit(buildEventMessage(event, clan, state));
  } catch (error) {
    console.error(`[events] Could not update the announcement of the event ${event.id}:`, error.message);
  }
}

module.exports = { buildEventMessage, announceEvent, updateAnnouncement };
