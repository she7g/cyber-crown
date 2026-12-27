const { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const clans = require('../../../database/repositories/clans');
const { isBotOwner, isClanOwner, hasAnyPermission } = require('../../permissions');
const { resolveClan } = require('../../resolveClan');
const groupOwnership = require('../../../services/groupOwnership');
const { buildClanDataPanel } = require('../../panels/clanDataPanel');
const moderationLog = require('../../../services/moderationLog');
const { renderClanPanel } = require('../../clanPanelData');

const KEY_WARNING =
  'Store this key somewhere safe (for example in the Roblox Secrets Store). It will not be shown again.';

// Replies are ephemeral so only the person who ran the command can see the API key.
// Commands that defer (create, which asks Roblox) are answered by editing the deferred reply.
function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// Only the bot owner can run these. Everything else is for the owner of the clan, except create (see below).
const BOT_OWNER_COMMANDS = new Set(['transfer']);

async function create(interaction) {
  // Registering a server as a clan needs the Administrator permission here, and owning the Roblox group.
  if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return reply(interaction, 'You need the Administrator permission in this server to register it as a clan.');
  }

  const name = interaction.options.getString('name', true);
  const groupId = interaction.options.getInteger('group_id', true);
  const universeId = interaction.options.getInteger('universe_id');
  const owner = interaction.options.getUser('owner') ?? interaction.user;

  if (owner.bot) return reply(interaction, 'A bot cannot own a clan.');

  // Checking the group asks Roblox, which can be slow.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const check = await groupOwnership.assertGroupOwner({
      groupId,
      discordId: interaction.user.id,
      isBotOwner: isBotOwner(interaction.user.id),
    });

    const clan = await clans.createClan({
      name,
      robloxGroupId: groupId,
      robloxUniverseId: universeId,
      discordGuildId: interaction.guildId,
      ownerDiscordId: owner.id,
    });

    return reply(
      interaction,
      [
        `Clan **${clan.name}** created for this server.`,
        `Clan ID: \`${clan.id}\``,
        `Owner: ${owner}`,
        '',
        'The owner creates the API key with `/clan regenerate-key`, so only they ever see it.',
        ...(check.note ? ['', `Note: ${check.note}`] : []),
      ].join('\n'),
    );
  } catch (error) {
    if (error instanceof groupOwnership.OwnershipError) return reply(interaction, error.message);
    if (error instanceof clans.DuplicateGroupError) {
      return reply(interaction, `A clan for Roblox group ${groupId} already exists.`);
    }
    if (error instanceof clans.GuildHasClanError) {
      return reply(interaction, 'This server already has a clan. Each server can have only one.');
    }
    throw error;
  }
}

async function transfer(interaction) {
  const { clan, error } = await resolveClan(interaction);

  if (error) return reply(interaction, error);

  const newOwner = interaction.options.getUser('new_owner', true);

  if (newOwner.bot) return reply(interaction, 'A bot cannot own a clan.');
  if (isClanOwner(clan, newOwner.id)) return reply(interaction, `${newOwner} already owns this clan.`);

  const updated = await clans.setOwner(clan.id, newOwner.id);

  return reply(
    interaction,
    `Ownership of **${updated.name}** was transferred to ${newOwner}. The previous owner can no longer manage this clan.`,
  );
}

// The panel with the settings of the clan. Who has clan.manage (and is not suspended) also gets the Modify buttons.
async function info(interaction, clan) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const canManage =
    isClanOwner(clan, interaction.user.id) ||
    ((await hasAnyPermission(interaction, clan, ['clan.manage'])) &&
      !(await moderationLog.getSuspension(clan.id, interaction.user.id)));

  return interaction.editReply(await renderClanPanel(clan, interaction.guild, { canManage }));
}

async function regenerateKey(interaction, clan) {
  const { apiKey } = await clans.rotateApiKey(clan.id);

  return reply(
    interaction,
    [
      `New API key for **${clan.name}**: \`${apiKey}\``,
      'Any previous key no longer works. Update it in your game.',
      '',
      KEY_WARNING,
    ].join('\n'),
  );
}

async function config(interaction, clan) {
  const updated = await clans.updateSettings(clan.id, {
    pointsLabel: interaction.options.getString('points_label'),
    reviewChannelId: interaction.options.getChannel('review_channel')?.id,
    announceChannelId: interaction.options.getChannel('announce_channel')?.id,
    reviewerRoleId: interaction.options.getRole('reviewer_role')?.id,
    logChannelId: interaction.options.getChannel('log_channel')?.id,
    eventsRoleId: interaction.options.getRole('events_role')?.id,
  });

  const channel = (id) => (id ? `<#${id}>` : 'not set');

  return reply(
    interaction,
    [
      `Settings for **${updated.name}**:`,
      `Points label: ${updated.pointsLabel}`,
      `Review channel: ${channel(updated.reviewChannelId)}`,
      `Announce channel: ${channel(updated.announceChannelId)}`,
      `Log channel: ${channel(updated.logChannelId)}`,
      `Reviewer role: ${updated.reviewerRoleId ? `<@&${updated.reviewerRoleId}>` : 'not set'}`,
      `Events role: ${updated.eventsRoleId ? `<@&${updated.eventsRoleId}>` : 'not set'}`,
    ].join('\n'),
  );
}

// The danger zone: a copy of the clan's data, or deleting all of it. The buttons are handled in buttons/clanData.js.
async function data(interaction, clan) {
  return interaction.reply({ ...buildClanDataPanel(clan), flags: MessageFlags.Ephemeral });
}

const handlers = { create, transfer, info, 'regenerate-key': regenerateKey, config, data };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clan')
    .setDescription('Manage the clan linked to this server.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Register this server as a clan. Needs Administrator and owning the Roblox group.')
        .addStringOption((option) =>
          option.setName('name').setDescription('Display name of the clan.').setRequired(true).setMaxLength(64),
        )
        .addIntegerOption((option) =>
          option.setName('group_id').setDescription('Roblox group ID.').setRequired(true).setMinValue(1),
        )
        .addUserOption((option) =>
          option.setName('owner').setDescription('Discord user who will own the clan. Default: you.'),
        )
        .addIntegerOption((option) =>
          option.setName('universe_id').setDescription('Roblox universe ID of the game (optional).').setMinValue(1),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('transfer')
        .setDescription('Bot owner only: give this clan to another owner.')
        .addUserOption((option) =>
          option.setName('new_owner').setDescription('Discord user who will own the clan.').setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('info').setDescription('Shows the clan and its settings.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('regenerate-key')
        .setDescription('Owner only: generate a new API key. The old key stops working immediately.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('config')
        .setDescription('Owner only: change the settings of this clan.')
        .addStringOption((option) =>
          option.setName('points_label').setDescription('Name of the points. The default is XP.').setMaxLength(32),
        )
        .addChannelOption((option) =>
          option
            .setName('review_channel')
            .setDescription('Channel where pending points are posted for review.')
            .addChannelTypes(ChannelType.GuildText),
        )
        .addChannelOption((option) =>
          option
            .setName('announce_channel')
            .setDescription('Channel where points, events, medals and promotions are announced.')
            .addChannelTypes(ChannelType.GuildText),
        )
        .addChannelOption((option) =>
          option
            .setName('log_channel')
            .setDescription('Channel where moderation actions are logged.')
            .addChannelTypes(ChannelType.GuildText),
        )
        .addRoleOption((option) =>
          option.setName('reviewer_role').setDescription('Role allowed to release or reject points.'),
        )
        .addRoleOption((option) =>
          option.setName('events_role').setDescription('Role mentioned in the reminder of every event.'),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('data').setDescription('Owner only: get a copy of the clan data, or delete all of it.'),
    ),

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();

    // A server has no clan before create, so it cannot go through the clan owner check below.
    if (subcommand === 'create') return handlers.create(interaction);

    if (BOT_OWNER_COMMANDS.has(subcommand)) {
      if (!isBotOwner(interaction.user.id)) return reply(interaction, 'Only the bot owner can use this command.');
      return handlers[subcommand](interaction);
    }

    const { clan, error } = await resolveClan(interaction);

    if (error) return reply(interaction, error);
    // Everyone can see the info panel. Its Modify buttons are only there for who may change the settings.
    if (subcommand === 'info') return handlers.info(interaction, clan);
    if (!isClanOwner(clan, interaction.user.id)) return reply(interaction, 'Only the clan owner can use this command.');

    return handlers[subcommand](interaction, clan);
  },
};
