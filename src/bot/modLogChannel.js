const { EmbedBuilder } = require('discord.js');
const moderationLog = require('../services/moderationLog');

// Posts every moderation log entry in the clan's log channel (if one is set). A problem posting never affects the
// action that was logged.
function registerModLogChannel(client) {
  moderationLog.events.on('logged', async ({ clan, entry }) => {
    if (!clan.logChannelId) return;

    try {
      const channel = await client.channels.fetch(clan.logChannelId);

      const embed = new EmbedBuilder()
        .setColor(entry.destructive ? 0xe74c3c : 0x3498db)
        .setTitle(moderationLog.actionLabel(entry.action))
        .addFields({ name: 'By', value: moderationLog.actorLabel(entry.actorId), inline: true })
        .setTimestamp(entry.createdAt);

      if (entry.target) embed.addFields({ name: 'Target', value: entry.target.slice(0, 1024), inline: true });
      if (entry.details) embed.addFields({ name: 'Details', value: entry.details.slice(0, 1024) });

      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (error) {
      console.error(`[modlog] Could not post to the log channel of ${clan.name}:`, error.message);
    }
  });
}

module.exports = { registerModLogChannel };
