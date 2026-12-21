const { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const serverTransfer = require('../../../services/serverTransfer');
const { resolveOwnedClan } = require('../../resolveClan');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// Step 1, in the server where the clan is now.
async function start(interaction) {
  const { clan, error } = await resolveOwnedClan(interaction);

  if (error) return reply(interaction, error);

  const { code, expiresAt } = await serverTransfer.startTransfer({ clan, actorId: interaction.user.id });

  return reply(
    interaction,
    [
      `Transfer code for **${clan.name}**: \`${code}\``,
      `It can be used once, and it expires <t:${Math.floor(expiresAt.getTime() / 1000)}:R>.`,
      '',
      'To move the clan:',
      '1. Add the bot to the new server.',
      '2. In the new server, run `/transferserver claim` with this code. You need to be an administrator there.',
      '',
      'When the clan moves, this server stops having a clan, and what depends on this server is cleared: the channels, the reviewer role, the roles of ranks, and the roles with permissions or hosting rights.',
      'Points, ranks, medals, punishments, events and the API key stay with the clan.',
    ].join('\n'),
  );
}

// Step 2, in the server the clan is moving to.
async function claim(interaction) {
  if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return reply(interaction, 'You need the Administrator permission in this server to move a clan here.');
  }

  try {
    const { clan } = await serverTransfer.claimTransfer({
      code: interaction.options.getString('code', true),
      guildId: interaction.guildId,
      actorId: interaction.user.id,
    });

    return await reply(
      interaction,
      [
        `**${clan.name}** now belongs to this server.`,
        '',
        'The channels and roles of the old server do not exist here, so set them again:',
        '• `/clan config` for the review, announcement and log channels, and the reviewer role',
        '• `/rank edit` for the Discord roles each rank gives',
        '• `/permissions` for the roles that have permissions (people who had a permission keep it)',
        '• `/eventtype hosts` for who can host events',
        '',
        'Points, ranks, medals, punishments, events and the API key were not touched.',
      ].join('\n'),
    );
  } catch (error) {
    if (error instanceof serverTransfer.TransferError) return reply(interaction, error.message);
    throw error;
  }
}

const handlers = { start, claim };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('transferserver')
    .setDescription('Moves the clan to another Discord server. Only the clan owner can.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand.setName('start').setDescription('Step 1, in the current server: creates a code to move the clan.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('claim')
        .setDescription('Step 2, in the new server: moves the clan here with the code.')
        .addStringOption((option) => option.setName('code').setDescription('The code from step 1.').setRequired(true).setMaxLength(30)),
    ),

  async execute(interaction) {
    return handlers[interaction.options.getSubcommand()](interaction);
  },
};
