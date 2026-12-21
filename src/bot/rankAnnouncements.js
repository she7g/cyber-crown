const { EmbedBuilder } = require('discord.js');
const roblox = require('../services/roblox');

const TITLES = { promote: 'New Promotion', demote: 'New Demotion', auto: 'New Auto Promotion' };

// Posts a promotion or demotion in the clan's announcement channel (if one is set). It never throws.
// kind is "promote", "demote" or "auto". from and to are the names shown to people, like "[T]: Trooper".
async function announceRankChange(client, clan, { kind, username, robloxUserId, from, to, moderatorDiscordId }) {
  if (!clan.announceChannelId) return;

  try {
    const channel = await client.channels.fetch(clan.announceChannelId);
    const headshot = await roblox.getHeadshotUrl(robloxUserId);

    const description =
      kind === 'auto'
        ? `Congratulations to **${username}** on reaching the requirements to be promoted to the next rank!`
        : `**${username}** was ${kind === 'promote' ? 'promoted' : 'demoted'}${moderatorDiscordId ? ` by <@${moderatorDiscordId}>` : ''}.`;

    const embed = new EmbedBuilder()
      .setColor(kind === 'demote' ? 0xe67e22 : 0x2ecc71)
      .setTitle(TITLES[kind])
      .setDescription(description)
      .addFields(
        { name: 'Past Rank', value: from ?? 'Unknown', inline: true },
        { name: kind === 'demote' ? 'Demoted To' : 'Promoted To', value: to, inline: true },
      )
      .setTimestamp();

    if (headshot) embed.setThumbnail(headshot);

    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error(`[rank] Could not announce the rank change of ${username}:`, error.message);
  }
}

module.exports = { announceRankChange };
