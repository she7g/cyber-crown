const { EmbedBuilder } = require('discord.js');
const eventReminders = require('../services/eventReminders');
const { describeUtc } = require('../services/eventTime');

const TICK_MS = 60 * 1000;
// A message can only hold so many mentions. The host and the role come first, then the people who asked to be reminded.
const MAX_MENTIONED_PEOPLE = 50;

function unix(date) {
  return Math.floor(date.getTime() / 1000);
}

// The reminder in the announcement channel: it mentions the host, the events role (if the clan has one) and everyone
// who pressed "Remind me".
async function sendReminder(client, { clan, event, subscriberIds }) {
  if (!clan.announceChannelId) return;

  const people = [...new Set([event.hostDiscordId, ...subscriberIds])].slice(0, MAX_MENTIONED_PEOPLE);
  const mentions = [clan.eventsRoleId ? `<@&${clan.eventsRoleId}>` : null, ...people.map((id) => `<@${id}>`)].filter(Boolean).join(' ');

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`⏰ ${event.typeName} starts soon`)
    .setDescription(`It starts <t:${unix(event.startsAt)}:R>, at <t:${unix(event.startsAt)}:t>. Host: <@${event.hostDiscordId}>.`)
    .addFields({ name: 'Notes', value: event.notes })
    .setFooter({ text: `${describeUtc(event.startsAt)} • Check in with the button of the announcement once it starts.` });

  const channel = await client.channels.fetch(clan.announceChannelId);

  await channel.send({
    content: mentions,
    embeds: [embed],
    allowedMentions: { users: people, roles: clan.eventsRoleId ? [clan.eventsRoleId] : [] },
  });
}

async function sendDirectMessage(client, userId, content) {
  const user = await client.users.fetch(userId);

  await user.send({ content });
}

// One problem with one notice (a closed channel, a person who blocks messages) never stops the others.
async function attempt(label, task) {
  try {
    await task();
  } catch (error) {
    console.error(`[events] Could not send the ${label}:`, error.message);
  }
}

async function runOnce(client) {
  const { reminders, started, overdue } = await eventReminders.collectDue();

  for (const item of reminders) await attempt('reminder', () => sendReminder(client, item));

  for (const { event } of started) {
    await attempt('start notice', () =>
      sendDirectMessage(
        client,
        event.hostDiscordId,
        `Your event **${event.typeName}** has started. People can check in with the button in its announcement. When it ends, run \`/event finish\` to send the attendance for review.`,
      ),
    );
  }

  for (const { event } of overdue) {
    await attempt('overdue notice', () =>
      sendDirectMessage(
        client,
        event.hostDiscordId,
        `Your event **${event.typeName}** ended more than an hour ago and is still open. Run \`/event finish\` to send the attendance for review, or \`/event cancel\` if it did not happen.`,
      ),
    );
  }
}

// Checks the schedule once a minute. The first check happens a minute after the bot starts, when it is surely connected.
function startEventScheduler(client) {
  let running = false;

  return setInterval(async () => {
    // A slow run must not overlap with the next one.
    if (running) return;

    running = true;

    try {
      await runOnce(client);
    } catch (error) {
      console.error('[events] The reminder check failed:', error);
    } finally {
      running = false;
    }
  }, TICK_MS);
}

module.exports = { startEventScheduler };
