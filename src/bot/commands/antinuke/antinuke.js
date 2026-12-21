const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const clansRepo = require('../../../database/repositories/clans');
const moderationLog = require('../../../services/moderationLog');
const { ownerIdOf } = require('../../permissions');
const { resolveOwnedClan } = require('../../resolveClan');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function status(interaction, clan) {
  const suspended = await moderationLog.listSuspensions(clan);

  const suspendedText = suspended.length
    ? suspended
        .map((item) => `<@${item.discordId}> — ${item.automatic ? 'automatic' : 'by the owner'}: ${item.reason}`.slice(0, 250))
        .join('\n')
        .slice(0, 1024)
    : 'Nobody';

  const embed = new EmbedBuilder()
    .setColor(clan.antinukeEnabled ? 0x2ecc71 : 0x95a5a6)
    .setTitle(`Anti-Nuke — ${clan.name}`)
    .addFields(
      { name: 'Status', value: clan.antinukeEnabled ? 'On' : 'Off', inline: true },
      { name: 'Limit', value: `${clan.antinukeLimit} destructive actions in ${clan.antinukeWindowMinutes} minutes`, inline: true },
      { name: 'Log channel', value: clan.logChannelId ? `<#${clan.logChannelId}>` : 'Not set. Choose one with `/clan config log_channel`.' },
      { name: 'Suspended moderators', value: suspendedText },
    )
    .setFooter({ text: 'Counted: game, Discord and global bans, mutes, blacklist adds and demotions. The clan owner is never limited.' });

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function config(interaction, clan) {
  const enabled = interaction.options.getBoolean('enabled');
  const limit = interaction.options.getInteger('limit');
  const windowMinutes = interaction.options.getInteger('window_minutes');

  if (enabled === null && limit === null && windowMinutes === null) {
    return reply(interaction, 'Give at least one option to change: `enabled`, `limit` or `window_minutes`.');
  }

  const updated = await clansRepo.setAntinuke(clan.id, { enabled, limit, windowMinutes });

  return reply(
    interaction,
    [
      `Anti-Nuke is **${updated.antinukeEnabled ? 'on' : 'off'}**.`,
      `Limit: ${updated.antinukeLimit} destructive actions in ${updated.antinukeWindowMinutes} minutes.`,
    ].join('\n'),
  );
}

async function suspend(interaction, clan) {
  const user = interaction.options.getUser('user', true);

  if (user.bot) return reply(interaction, 'Bots do not have moderator permissions.');
  if (user.id === ownerIdOf(clan)) return reply(interaction, 'The clan owner cannot be suspended.');

  const suspension = await moderationLog.suspendModerator({
    clan,
    discordId: user.id,
    reason: interaction.options.getString('reason') ?? 'Suspended by the clan owner.',
    suspendedBy: interaction.user.id,
  });

  if (!suspension) return reply(interaction, `${user} is already suspended.`);

  return reply(interaction, `${user} is suspended. They cannot use any moderator command until you run \`/antinuke unsuspend\`.`);
}

async function unsuspend(interaction, clan) {
  const user = interaction.options.getUser('user', true);
  const lifted = await moderationLog.liftSuspension({ clan, discordId: user.id, liftedBy: interaction.user.id });

  return reply(interaction, lifted ? `${user} can use their permissions again.` : `${user} is not suspended.`);
}

const handlers = { status, config, suspend, unsuspend };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('antinuke')
    .setDescription('Owner only: protect the clan from moderators who do too many destructive actions.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) => subcommand.setName('status').setDescription('Shows the settings and who is suspended.'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('config')
        .setDescription('Changes the Anti-Nuke settings.')
        .addBooleanOption((option) => option.setName('enabled').setDescription('Turn Anti-Nuke on or off.'))
        .addIntegerOption((option) =>
          option.setName('limit').setDescription('How many destructive actions one moderator can do in the window.').setMinValue(1).setMaxValue(100),
        )
        .addIntegerOption((option) =>
          option.setName('window_minutes').setDescription('The window, in minutes.').setMinValue(1).setMaxValue(1440),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('suspend')
        .setDescription('Takes away all the moderator permissions of someone, until you lift it.')
        .addUserOption((option) => option.setName('user').setDescription('The moderator to suspend.').setRequired(true))
        .addStringOption((option) => option.setName('reason').setDescription('Why.').setMaxLength(300)),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('unsuspend')
        .setDescription('Gives the permissions back to a suspended moderator.')
        .addUserOption((option) => option.setName('user').setDescription('The moderator.').setRequired(true)),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return reply(interaction, error);

    return handlers[interaction.options.getSubcommand()](interaction, clan);
  },
};
