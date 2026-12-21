const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const blacklistService = require('../../../services/blacklist');
const moderation = require('../../../services/moderation');
const roleSync = require('../../../services/roleSync');
const { isClanOwner } = require('../../permissions');
const { resolveClanWithPermission } = require('../../resolveClan');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function add(interaction, clan) {
  const reason = interaction.options.getString('reason');
  const displayReason = interaction.options.getString('display_reason');

  const { target } = await blacklistService.add({
    clan,
    executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
    username: interaction.options.getString('username', true).trim(),
    reason: reason ?? undefined,
    displayReason: displayReason ?? undefined,
  });

  // If the person is linked and in this server, take their roles away now instead of waiting for /update.
  let revoked = null;

  try {
    revoked = await roleSync.applyBlacklist({ guild: interaction.guild, clan, robloxUserId: target.id });
  } catch (error) {
    console.error('[blacklist] Could not remove the roles right away:', error.message);
  }

  const lines = [
    `**${target.name}** was added to the blacklist.`,
    'They cannot link their account in this server and get no roles from `/update`. Games that check the blacklist will kick them when they join.',
  ];

  if (revoked && revoked.removed.length > 0) lines.push(`Their Discord roles were removed (${revoked.removed.length}).`);

  return reply(interaction, lines.join('\n'));
}

async function remove(interaction, clan) {
  const { target } = await blacklistService.remove({
    clan,
    executor: { discordId: interaction.user.id },
    username: interaction.options.getString('username', true).trim(),
  });

  return reply(interaction, `**${target.name}** is no longer blacklisted. They can run \`/update\` to get their roles back.`);
}

async function list(interaction, clan) {
  const { entries, total } = await blacklistService.list({ clan });

  const embed = new EmbedBuilder()
    .setColor(0x992d22)
    .setTitle(`Blacklist — ${clan.name}`)
    .setDescription(total === 0 ? 'Nobody is blacklisted.' : `${total} blacklisted. Showing the ${entries.length} most recent.`);

  for (const entry of entries) {
    const lines = [`By <@${entry.addedBy}> • <t:${Math.floor(entry.createdAt.getTime() / 1000)}:R>`];

    if (entry.reason) lines.push(`Reason: ${entry.reason.slice(0, 300)}`);
    if (entry.displayReason) lines.push(`Shown to the player: ${entry.displayReason.slice(0, 200)}`);

    embed.addFields({ name: `${entry.robloxUsername} (${entry.robloxUserId})`, value: lines.join('\n') });
  }

  return interaction.editReply({ embeds: [embed] });
}

const handlers = { add, remove, list };

const REQUIRED_PERMISSIONS = {
  add: ['blacklist.add'],
  remove: ['blacklist.remove'],
  list: ['blacklist.add', 'blacklist.remove'],
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('blacklist')
    .setDescription('Manage the blacklist of this clan.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('add')
        .setDescription('Blacklists a Roblox account.')
        .addStringOption((option) =>
          option.setName('username').setDescription('Roblox username.').setRequired(true).setMinLength(3).setMaxLength(20),
        )
        .addStringOption((option) =>
          option.setName('reason').setDescription('Why. Only moderators see it.').setMaxLength(1000),
        )
        .addStringOption((option) =>
          option.setName('display_reason').setDescription('What the game shows when it kicks them.').setMaxLength(200),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('remove')
        .setDescription('Takes a Roblox account off the blacklist.')
        .addStringOption((option) =>
          option.setName('username').setDescription('Roblox username.').setRequired(true).setMinLength(3).setMaxLength(20),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('Shows the blacklist.')),

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const { clan, error } = await resolveClanWithPermission(interaction, REQUIRED_PERMISSIONS[subcommand]);

    if (error) return reply(interaction, error);

    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      return await handlers[subcommand](interaction, clan);
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
