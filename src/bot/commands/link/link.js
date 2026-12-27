const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const clansRepo = require('../../../database/repositories/clans');
const accountLinking = require('../../../services/accountLinking');

// Replies are ephemeral so the verification code is only visible to the person who asked for it.
function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// In a server with a clan, that clan's blacklist applies. In direct messages there is no clan to check.
async function clanContext(interaction) {
  if (!interaction.guildId) return {};

  const guildClans = await clansRepo.findByGuild(interaction.guildId);

  return guildClans.length === 1 ? { clanId: guildClans[0].id, minAccountAgeDays: guildClans[0].minAccountAgeDays } : {};
}

async function start(interaction) {
  const username = interaction.options.getString('roblox_username', true).trim();
  const { code, robloxUser, expiresAt } = await accountLinking.startLinking(interaction.user.id, username, await clanContext(interaction));
  const expires = Math.floor(expiresAt.getTime() / 1000);

  return reply(
    interaction,
    [
      `Linking **${robloxUser.name}**. Put this phrase in your Roblox profile description (the "About" section):`,
      `\`${code}\``,
      '',
      'Then run `/link confirm`.',
      `The code expires <t:${expires}:R>. You can remove the phrase from your profile once you are linked.`,
    ].join('\n'),
  );
}

async function confirm(interaction) {
  const link = await accountLinking.confirmLinking(interaction.user.id, await clanContext(interaction));

  return reply(
    interaction,
    `Linked to **${link.robloxUsername}**. You can remove the code from your profile now.`,
  );
}

async function status(interaction) {
  const link = await accountLinking.getLink(interaction.user.id);

  if (!link) return reply(interaction, 'Your Discord account is not linked to a Roblox account. Use `/link start`.');

  return reply(interaction, `Linked to Roblox account **${link.robloxUsername}** (ID ${link.robloxUserId}).`);
}

async function remove(interaction) {
  const removed = await accountLinking.unlink(interaction.user.id);

  return reply(interaction, removed ? 'Your Roblox account was unlinked.' : 'You have no linked account.');
}

const handlers = { start, confirm, status, remove };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('link')
    .setDescription('Link your Discord account to your Roblox account.')
    .setContexts(InteractionContextType.Guild, InteractionContextType.BotDM)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('start')
        .setDescription('Start linking: you will get a code to put in your Roblox profile.')
        .addStringOption((option) =>
          option
            .setName('roblox_username')
            .setDescription('Your Roblox username.')
            .setRequired(true)
            .setMinLength(3)
            .setMaxLength(20),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('confirm').setDescription('Finish linking after putting the code in your profile.'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('status').setDescription('Show which Roblox account is linked to you.'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('remove').setDescription('Unlink your Roblox account.'),
    ),

  async execute(interaction) {
    try {
      return await handlers[interaction.options.getSubcommand()](interaction);
    } catch (error) {
      // LinkError messages are written for users; anything else is an unexpected failure.
      if (error instanceof accountLinking.LinkError) return reply(interaction, error.message);
      throw error;
    }
  },
};
