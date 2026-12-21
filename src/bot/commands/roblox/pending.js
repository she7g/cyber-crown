const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../../../services/moderation');
const moderationLog = require('../../../services/moderationLog');
const joinRequests = require('../../../services/joinRequests');
const { resolveRobloxTarget } = require('../../../services/rankChanges');
const { resolveClanWithPermission } = require('../../resolveClan');

// Who an action is about: a Roblox username or a Discord user who linked their account.
function targetOptions(interaction) {
  const username = interaction.options.getString('username');
  const discordUser = interaction.options.getUser('user');

  return { username: username ? username.trim() : undefined, discordUserId: discordUser ? discordUser.id : undefined };
}

async function list(interaction, clan) {
  const page = await joinRequests.listPending({ clan });

  if (page.requests.length === 0) return interaction.editReply({ content: 'Nobody is waiting to join the group right now.' });

  const lines = page.requests.map((request) => {
    const when = Math.floor(Date.parse(request.requestedAt) / 1000);

    return `• **${request.username ?? 'Unknown'}** (${request.robloxUserId})${Number.isFinite(when) ? ` — asked <t:${when}:R>` : ''}`;
  });

  const embed = new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle(`Waiting to join — ${clan.name}`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: page.nextPageToken ? 'There are more. Accept or decline some to see the rest.' : 'Use /pending accept or /pending decline.' });

  return interaction.editReply({ embeds: [embed] });
}

// accept and decline share everything but the action.
function answer(action) {
  return async (interaction, clan) => {
    const target = await resolveRobloxTarget(targetOptions(interaction));

    await joinRequests[action]({ clan, robloxUserId: Number(target.id) });

    await moderationLog.record({
      clan,
      actorId: interaction.user.id,
      action: action === 'accept' ? 'pending.accept' : 'pending.decline',
      target: `${target.name} (${target.id})`,
    });

    return interaction.editReply({
      content:
        action === 'accept'
          ? `**${target.name}** was accepted into the group. They can run \`/update\` to get their roles.`
          : `The request of **${target.name}** was declined.`,
    });
  };
}

const handlers = { list, accept: answer('accept'), decline: answer('decline') };

const usernameOption = (option) =>
  option.setName('username').setDescription('Roblox username. Give this or a Discord user.').setMinLength(3).setMaxLength(20);
const userOption = (option) => option.setName('user').setDescription('Or a Discord user who linked their Roblox account.');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('pending')
    .setDescription('Manage the people waiting to join the Roblox group of the clan.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('Shows who is waiting to join the group.'))
    .addSubcommand((subcommand) =>
      subcommand.setName('accept').setDescription('Accepts a join request.').addStringOption(usernameOption).addUserOption(userOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('decline').setDescription('Declines a join request.').addStringOption(usernameOption).addUserOption(userOption),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['pending.manage']);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    // Everything here asks Roblox, which can be slow.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      return await handlers[interaction.options.getSubcommand()](interaction, clan);
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return interaction.editReply({ content: caught.message });
      throw caught;
    }
  },
};
