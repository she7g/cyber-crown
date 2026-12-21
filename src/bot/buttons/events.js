const { MessageFlags } = require('discord.js');
const events = require('../../services/events');
const eventReminders = require('../../services/eventReminders');
const { resolveClan } = require('../resolveClan');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function checkIn(interaction, clan, eventId) {
  const { event, alreadyCheckedIn } = await events.checkIn({ clan, eventId, discordId: interaction.user.id });

  return reply(
    interaction,
    alreadyCheckedIn ? `You are already checked in for **${event.typeName}**.` : `You are checked in for **${event.typeName}**. Thanks for coming!`,
  );
}

// Pressing once turns the reminder on, pressing again turns it off.
async function remind(interaction, clan, eventId) {
  const { event, subscribed } = await eventReminders.toggleReminder({ clan, eventId, discordId: interaction.user.id });

  return reply(
    interaction,
    subscribed
      ? `I will mention you shortly before **${event.typeName}** starts. Press the button again to cancel it.`
      : `You will not be reminded about **${event.typeName}** anymore.`,
  );
}

const handlers = { checkin: checkIn, remind };

module.exports = {
  prefix: 'event',

  // The buttons under the announcement of an event: Check in and Remind me.
  async execute(interaction) {
    const [, action, eventId] = interaction.customId.split(':');
    const handler = handlers[action];

    if (!handler) return reply(interaction, 'This button is not valid anymore.');

    const { clan, error } = await resolveClan(interaction);

    if (error) return reply(interaction, error);

    try {
      return await handler(interaction, clan, eventId);
    } catch (caught) {
      if (caught instanceof events.EventError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
