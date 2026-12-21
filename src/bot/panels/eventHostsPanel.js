const { ActionRowBuilder, EmbedBuilder, MentionableSelectMenuBuilder } = require('discord.js');

// The panel to choose who can host an event type: Discord roles and people in one select menu.
// grants = [{ subjectType: 'role' | 'user', subjectId }] of this type.
function buildHostsPanel(type, grants) {
  const lines = [
    ...grants.filter((grant) => grant.subjectType === 'role').map((grant) => `<@&${grant.subjectId}>`),
    ...grants.filter((grant) => grant.subjectType === 'user').map((grant) => `<@${grant.subjectId}>`),
  ];

  const embed = new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle(`Who can host ${type.name}`)
    .setDescription(lines.length > 0 ? lines.join('\n') : 'Nobody yet. The clan owner can always host.')
    .setFooter({ text: 'Pick the roles and people below. What you pick replaces this list.' });

  const menu = new MentionableSelectMenuBuilder()
    .setCustomId(`evt:hosts:${type.id}`)
    .setPlaceholder('Choose roles and people')
    .setMinValues(0)
    .setMaxValues(25);

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

module.exports = { buildHostsPanel };
