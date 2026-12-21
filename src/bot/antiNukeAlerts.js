const { EmbedBuilder } = require('discord.js');
const { ownerIdOf } = require('./permissions');

// Tells the clan owner that Anti-Nuke suspended a moderator: in the log channel (if one is set) and by direct message.
// It never throws.
async function notifyAntiNuke(client, clan, actorId, reason) {
  const embed = new EmbedBuilder()
    .setColor(0xe74c3c)
    .setTitle('Anti-Nuke suspended a moderator')
    .setDescription(`<@${actorId}> lost their moderator permissions in **${clan.name}**.`)
    .addFields({ name: 'Why', value: reason }, { name: 'To undo it', value: 'Use `/antinuke unsuspend`.' })
    .setTimestamp();

  if (clan.logChannelId) {
    try {
      const channel = await client.channels.fetch(clan.logChannelId);
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (error) {
      console.error('[antinuke] Could not post the alert in the log channel:', error.message);
    }
  }

  try {
    const owner = await client.users.fetch(ownerIdOf(clan));
    await owner.send({ embeds: [embed] });
  } catch (error) {
    console.error('[antinuke] Could not message the clan owner:', error.message);
  }
}

module.exports = { notifyAntiNuke };
