const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContainerBuilder,
  MessageFlags,
  RoleSelectMenuBuilder,
  SectionBuilder,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require('discord.js');

// The "See info" menu: what each line of the panel is for.
const EXPLANATIONS = [
  { value: 'id', label: 'Clan ID', text: 'The ID of the clan in this bot.' },
  { value: 'name', label: 'XP Name', text: 'What this clan calls its points. It is shown in `/xp`, ranks and announcements.' },
  { value: 'emoji', label: 'XP Emoji', text: 'An emoji shown next to the points in `/xp`.' },
  { value: 'reason', label: 'Reason Required', text: 'When true, commands that have a `reason` option (like `/promote`, `/setxp` or `/medal award`) refuse to run without it.' },
  { value: 'channel', label: 'Audit Channel', text: 'Every moderation action is posted in this channel.' },
  { value: 'announce', label: 'Announce Channel', text: 'Released points, events, medals and promotions are announced here.' },
  { value: 'events', label: 'Events Role', text: 'A role mentioned in the reminder of every event.' },
  { value: 'age', label: 'Minimum Account Age', text: 'Roblox accounts younger than this cannot be linked in this server with `/link`, or accepted into the group with `/pending`.' },
  { value: 'actions', label: 'Roblox Actions', text: 'Ranks, join requests and game bans use the Roblox API key of the clan, set with `/roblox key`.' },
];

function text(content) {
  return new TextDisplayBuilder().setContent(content);
}

function channelMenu(action, placeholder, current, exists) {
  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(`clanpanel:${action}`)
    .setPlaceholder(placeholder)
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(0)
    .setMaxValues(1);

  if (current && exists) menu.addDefaultChannels(current);

  return menu;
}

function roleMenu(action, placeholder, current, exists) {
  const menu = new RoleSelectMenuBuilder().setCustomId(`clanpanel:${action}`).setPlaceholder(placeholder).setMinValues(0).setMaxValues(1);

  if (current && exists) menu.addDefaultRoles(current);

  return menu;
}

// The panel of /clan info. canManage adds the Modify buttons. editing = 'channel', 'announce' or 'events' shows the menu
// of that line. exists says which of the saved channels and role still exist: a menu cannot preselect a deleted one.
function buildClanPanel(clan, { canManage, iconUrl, hasRobloxKey, exists = {}, editing }) {
  const container = new ContainerBuilder().setAccentColor(0xa0468c);
  const heading = [
    text('**Clan**'),
    text(`## [${clan.name.replace(/[[\]]/g, '')}](https://www.roblox.com/communities/${clan.robloxGroupId})`),
  ];

  // A section needs something on its right, so without an icon the heading is plain text.
  if (iconUrl) {
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents(...heading).setThumbnailAccessory(new ThumbnailBuilder().setURL(iconUrl)),
    );
  } else {
    container.addTextDisplayComponents(...heading);
  }

  // A line with a Modify button when the person may change it, and only the text otherwise. menu() adds the picker of the
  // line under it while it is being edited.
  const setting = (action, content, menu) => {
    if (!canManage) {
      container.addTextDisplayComponents(text(content));
      return;
    }

    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(text(content))
        .setButtonAccessory(new ButtonBuilder().setCustomId(`clanpanel:${action}`).setLabel('Modify').setStyle(ButtonStyle.Secondary)),
    );

    if (menu && editing === action) container.addActionRowComponents(new ActionRowBuilder().addComponents(menu()));
  };

  const channel = (id) => (id ? `<#${id}>` : 'not set');

  container.addTextDisplayComponents(text(`**Clan ID:** ${clan.id}`));
  setting('points', `**XP Name:** ${clan.pointsLabel}`);
  setting('emoji', `**XP Emoji:** ${clan.pointsEmoji ?? 'none'}`);
  setting('reason', `**Reason Required:** ${clan.reasonRequired ? 'true' : 'false'}`);
  setting('channel', `**Audit Channel:** ${channel(clan.logChannelId)}`, () =>
    channelMenu('channel', 'Choose the audit channel (clear it to turn it off)', clan.logChannelId, exists.channel),
  );
  setting('announce', `**Announce Channel:** ${channel(clan.announceChannelId)}`, () =>
    channelMenu('announce', 'Choose the announcement channel (clear it to turn it off)', clan.announceChannelId, exists.announce),
  );
  setting('events', `**Events Role:** ${clan.eventsRoleId ? `<@&${clan.eventsRoleId}>` : 'not set'}`, () =>
    roleMenu('events', 'Choose the events role (clear it to turn it off)', clan.eventsRoleId, exists.events),
  );
  setting('age', `**Minimum Account Age:** ${clan.minAccountAgeDays ?? 0} days`);
  container.addTextDisplayComponents(text(`**Roblox Actions:** ${hasRobloxKey ? "Using the clan's API key" : 'No API key set (`/roblox key`)'}`));

  container.addSeparatorComponents(new SeparatorBuilder());
  container.addTextDisplayComponents(text('See info'));
  container.addActionRowComponents(
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('clanpanel:info')
        .setPlaceholder('Make a selection')
        .addOptions(EXPLANATIONS.map(({ value, label }) => ({ value, label }))),
    ),
  );

  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = { EXPLANATIONS, buildClanPanel };
