const { ChannelType, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const clansRepo = require('../../../database/repositories/clans');
const { resolveClanWithPermission } = require('../../resolveClan');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

function describe(clan) {
  const lines = [
    `Smartlog: **${clan.smartlogEnabled ? 'on' : 'off'}**`,
    `Channel: ${clan.reviewChannelId ? `<#${clan.reviewChannelId}>` : 'not set'}`,
    clan.smartlogEnabled
      ? 'Points wait until someone with `smartlog.review` releases them.'
      : 'Points count right away, without review. Batches that were already waiting can still be released or rejected.',
  ];

  if (clan.smartlogEnabled && !clan.reviewChannelId) lines.push('⚠️ Without a channel nobody sees the points that are waiting.');

  return lines.join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('smartlog')
    .setDescription('The review of the points sent by the game and by events.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('config')
        .setDescription('Shows or changes the smartlog. Needs smartlog.manage.')
        .addBooleanOption((option) =>
          option.setName('enabled').setDescription('True: points wait for review. False: they count right away.'),
        )
        .addChannelOption((option) =>
          option.setName('channel').setDescription('Channel where pending points are reviewed.').addChannelTypes(ChannelType.GuildText),
        ),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['smartlog.manage']);

    if (error) return reply(interaction, error);

    const enabled = interaction.options.getBoolean('enabled');
    const channel = interaction.options.getChannel('channel');
    let updated = clan;

    if (channel) updated = await clansRepo.setSetting(clan.id, 'review_channel_id', channel.id);
    if (enabled !== null) updated = await clansRepo.setSetting(clan.id, 'smartlog_enabled', enabled);

    return reply(interaction, describe(updated));
  },
};
