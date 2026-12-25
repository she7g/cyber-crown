const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} = require('discord.js');
const clansRepo = require('../../../database/repositories/clans');
const ranksRepo = require('../../../database/repositories/ranks');
const ranksService = require('../../../services/ranks');
const roblox = require('../../../services/roblox');
const roleSync = require('../../../services/roleSync');
const { resolveClan, resolveClanWithPermission } = require('../../resolveClan');
const { buildRankPanel } = require('../../panels/rankPanel');

const EDIT_OPTIONS = ['name', 'roblox_rank', 'xp', 'prefix', 'auto_rank'];

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function replyWithPanel(interaction, clan, rankId, content) {
  const { rank, index, total } = await ranksService.getPanelData(clan, rankId);

  return interaction.reply({
    content,
    ...buildRankPanel(rank, { index, total }, interaction.guild, clan.pointsLabel),
    flags: MessageFlags.Ephemeral,
  });
}

async function create(interaction, clan) {
  const rank = await ranksService.createRank(clan, {
    name: interaction.options.getString('name', true),
    robloxRank: interaction.options.getInteger('roblox_rank'),
    xp: interaction.options.getInteger('xp'),
    prefix: interaction.options.getString('prefix'),
    autoRank: interaction.options.getBoolean('auto_rank'),
  });

  return replyWithPanel(interaction, clan, rank.id, `Rank **${rank.name}** created. Pick the roles it gives below.`);
}

async function edit(interaction, clan) {
  const rankId = interaction.options.getString('rank', true);

  if (EDIT_OPTIONS.some((name) => interaction.options.get(name) !== null)) {
    await ranksService.editRank(clan, rankId, {
      name: interaction.options.getString('name'),
      robloxRank: interaction.options.getInteger('roblox_rank'),
      xp: interaction.options.getInteger('xp'),
      prefix: interaction.options.getString('prefix'),
      autoRank: interaction.options.getBoolean('auto_rank'),
    });
  }

  return replyWithPanel(interaction, clan, rankId, undefined);
}

async function remove(interaction, clan) {
  const { rank } = await ranksService.getPanelData(clan, interaction.options.getString('rank', true));

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`rank:delete:${rank.id}`).setLabel('Delete').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`rank:cancel:${rank.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );

  return interaction.reply({
    content: `Delete the rank **${rank.name}**? The roles linked to it will stop being given by it.`,
    components: [buttons],
    flags: MessageFlags.Ephemeral,
  });
}

async function list(interaction, clan) {
  const ranks = await ranksRepo.listRanks(clan.id);

  if (ranks.length === 0) return reply(interaction, 'This clan has no ranks yet. Use `/rank create` or `/rank import`.');

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Ranks — ${clan.name}`)
    .setDescription(
      [
        'Listed from the lowest rank to the highest.',
        '🔒 = auto-rank is disabled for that rank.',
        `Nickname template: ${clan.nicknameTemplate ? `\`${clan.nicknameTemplate}\`` : 'disabled'}`,
      ].join('\n'),
    )
    .addFields(
      ranks.map((rank) => ({
        name: `${rank.name}${rank.autoRank ? '' : ' 🔒'}`,
        value: ranksService.describeRank(rank, clan.pointsLabel),
        inline: true,
      })),
    );

  return interaction.reply({ embeds: [embed] });
}

async function nickname(interaction, clan) {
  const template = interaction.options.getString('template', true).trim();

  if (template.toLowerCase() === 'off') {
    await clansRepo.setNicknameTemplate(clan.id, null);
    return reply(interaction, 'Automatic nicknames are now disabled.');
  }

  if (!template.includes('{username}')) {
    return reply(interaction, 'The template must contain `{username}`. Example: `[{rank}] {username}`.');
  }

  await clansRepo.setNicknameTemplate(clan.id, template);
  const preview = roleSync.buildNickname(template, { username: 'ExampleUser', rankName: 'Trooper' });

  return reply(interaction, `Nickname template saved. Preview: \`${preview}\``);
}

// Creates a clan rank for each rank of the Roblox group, so they only have to be linked to roles afterwards.
async function importRanks(interaction, clan) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const groupRoles = await roblox.getGroupRoles(clan.robloxGroupId);

  if (!groupRoles) return reply(interaction, 'Roblox did not find the group of this clan.');

  const result = await ranksService.importFromRoblox(clan, groupRoles);
  const lines = [`Imported **${result.created}** new rank(s) from the Roblox group.`];

  if (result.updated.length > 0) {
    const changes = result.updated.map((change) => `${change.name}: ID ${change.from ?? '—'} → ${change.to}`).join(', ');

    lines.push(`Updated the ID of **${result.updated.length}** rank(s), and kept everything else about them: ${changes}.`);
    lines.push('Run `/bulkupdate` so members get the roles of their rank with the new IDs.');
  }

  for (const conflict of result.conflicts) {
    lines.push(
      `Could not change **${conflict.name}** to ID ${conflict.to}: the rank **${conflict.heldBy}** already uses it. Fix one of them with \`/rank edit\`.`,
    );
  }

  if (result.skippedLinked > 0) lines.push(`${result.skippedLinked} skipped: already linked to a clan rank.`);
  if (result.skippedName > 0) lines.push(`${result.skippedName} skipped: a rank with the same name already exists.`);
  if (result.skippedLimit > 0) lines.push(`${result.skippedLimit} skipped: a clan can have at most ${ranksService.MAX_RANKS_PER_CLAN} ranks.`);
  if (result.created > 0) lines.push('Use `/rank edit` to choose the Discord roles each rank gives.');

  return reply(interaction, lines.join('\n'));
}

const handlers = { create, edit, delete: remove, list, nickname, import: importRanks };

// list is open to everyone. The rest need a permission granted with /permissions.
const REQUIRED_PERMISSIONS = {
  create: ['rank.create'],
  edit: ['rank.edit'],
  delete: ['rank.delete'],
  nickname: ['rank.edit'],
  import: ['rank.create'],
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Manage the ranks of the clan.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Creates a rank at the end of the order.')
        .addStringOption((option) => option.setName('name').setDescription('Name of the rank.').setRequired(true).setMaxLength(32))
        .addIntegerOption((option) =>
          option.setName('roblox_rank').setDescription('Roblox group rank (0-255) this rank is linked to.').setMinValue(0).setMaxValue(255),
        )
        .addIntegerOption((option) => option.setName('xp').setDescription('XP needed to reach this rank.').setMinValue(0))
        .addStringOption((option) => option.setName('prefix').setDescription('Nickname prefix for this rank.').setMaxLength(16))
        .addBooleanOption((option) => option.setName('auto_rank').setDescription('Promote to this rank automatically with XP.')),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('edit')
        .setDescription('Changes a rank, the roles it gives and its place in the order.')
        .addStringOption((option) =>
          option.setName('rank').setDescription('The rank to edit.').setRequired(true).setAutocomplete(true),
        )
        .addStringOption((option) => option.setName('name').setDescription('New name.').setMaxLength(32))
        .addIntegerOption((option) =>
          option.setName('roblox_rank').setDescription('Roblox group rank (0-255) this rank is linked to.').setMinValue(0).setMaxValue(255),
        )
        .addIntegerOption((option) => option.setName('xp').setDescription('XP needed to reach this rank.').setMinValue(0))
        .addStringOption((option) => option.setName('prefix').setDescription('Nickname prefix. Type off to remove it.').setMaxLength(16))
        .addBooleanOption((option) => option.setName('auto_rank').setDescription('Promote to this rank automatically with XP.')),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('delete')
        .setDescription('Deletes a rank.')
        .addStringOption((option) =>
          option.setName('rank').setDescription('The rank to delete.').setRequired(true).setAutocomplete(true),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('Shows the ranks of the clan.'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('nickname')
        .setDescription('Sets the automatic nickname template.')
        .addStringOption((option) =>
          option
            .setName('template')
            .setDescription('Use {username} and {rank}, for example [{rank}] {username}. Type off to disable.')
            .setRequired(true)
            .setMaxLength(64),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('import').setDescription('Creates missing ranks from the Roblox group, and updates the ID of ranks with the same name.'),
    ),

  // Suggests the clan's ranks while the user types the "rank" option. The chosen value is the rank ID.
  async autocomplete(interaction) {
    const { clan } = await resolveClan(interaction);

    if (!clan) return interaction.respond([]);

    const typed = interaction.options.getFocused().toLowerCase();
    const ranks = await ranksRepo.listRanks(clan.id);

    return interaction.respond(
      ranks
        .filter((rank) => rank.name.toLowerCase().includes(typed))
        .slice(0, 25)
        .map((rank) => ({ name: rank.name, value: rank.id })),
    );
  },

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const required = REQUIRED_PERMISSIONS[subcommand];
    const { clan, error } = required ? await resolveClanWithPermission(interaction, required) : await resolveClan(interaction);

    if (error) return reply(interaction, error);

    try {
      return await handlers[subcommand](interaction, clan);
    } catch (caught) {
      if (caught instanceof ranksService.RankError) return reply(interaction, caught.message);
      if (caught instanceof roblox.RobloxApiError) {
        console.error('[rank]', caught.message);
        return reply(interaction, 'Roblox is not responding right now. Try again in a minute.');
      }
      throw caught;
    }
  },
};
