const { EmbedBuilder } = require('discord.js');
const roblox = require('../services/roblox');
const { medalLabel } = require('../services/medals');

// Posts a new medal in the clan's announcement channel (if one is set). It never throws.
async function announceMedal(client, clan, { medal, username, robloxUserId, awardedBy, reason }) {
  if (!clan.announceChannelId) return;

  try {
    const channel = await client.channels.fetch(clan.announceChannelId);
    const headshot = await roblox.getHeadshotUrl(robloxUserId);

    const embed = new EmbedBuilder()
      .setColor(0xf1c40f)
      .setTitle('New Medal')
      .setDescription(`**${username}** was awarded **${medalLabel(medal)}**${awardedBy ? ` by <@${awardedBy}>` : ''}.`)
      .setTimestamp();

    if (medal.description) embed.addFields({ name: 'About this medal', value: medal.description });
    if (reason) embed.addFields({ name: 'Reason', value: reason });
    if (headshot) embed.setThumbnail(headshot);

    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error(`[medal] Could not announce the medal of ${username}:`, error.message);
  }
}

module.exports = { announceMedal };
