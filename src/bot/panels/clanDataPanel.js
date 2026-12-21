const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');

// The "danger zone" of /clan data: a copy of the clan's data, or deleting all of it.
function buildClanDataPanel(clan) {
  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`${clan.name} - Clan data`)
    .setDescription(
      [
        '# DANGER ZONE!',
        '',
        '📜 **Request Data**: sends you a file with a copy of all the data of the clan (ranks, points, medals, punishments, events and more). API keys and other secrets are never included.',
        '',
        '⚠️ **Delete Data**: deletes all the data of the clan, and this cannot be undone!',
        '',
        'To move the clan to another server, use `/transferserver`.',
      ].join('\n'),
    );

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('clandata:export').setLabel('Request Data').setEmoji('📜').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('clandata:delete').setLabel('Delete Data').setEmoji('⚠️').setStyle(ButtonStyle.Danger),
  );

  return { embeds: [embed], components: [buttons] };
}

module.exports = { buildClanDataPanel };
