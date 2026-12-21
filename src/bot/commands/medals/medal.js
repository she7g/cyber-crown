const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
} = require('discord.js');
const moderation = require('../../../services/moderation');
const medals = require('../../../services/medals');
const { resolveClan, resolveClanWithPermission } = require('../../resolveClan');
const { announceMedal } = require('../../medalAnnouncements');
const { giveMedalRoles, takeMedalRoles, summarizeRoles } = require('../../medalRoles');

// Role options of the commands. A medal can give up to 10 roles in total: create gives one, and edit adds or removes one at a time.
const CREATE_ROLE_OPTIONS = ['role'];
const ADD_ROLE_OPTIONS = ['add_role'];
const REMOVE_ROLE_OPTIONS = ['remove_role'];

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// Who an action is about: a Roblox username or a Discord user who linked their account.
function targetOptions(interaction) {
  const username = interaction.options.getString('username');
  const discordUser = interaction.options.getUser('user');

  return { username: username ? username.trim() : undefined, discordUserId: discordUser ? discordUser.id : undefined };
}

// The roles chosen in some role options. Roles that a medal will give must be roles the bot can manage, or the medal
// could never give them.
function rolesFrom(interaction, optionNames, { mustManage }) {
  const roleIds = [];

  for (const optionName of optionNames) {
    const role = interaction.options.getRole(optionName);

    if (!role) continue;

    if (role.id === interaction.guildId) throw new medals.MedalError('@everyone cannot be a medal role.');

    if (mustManage) {
      if (role.managed) throw new medals.MedalError(`<@&${role.id}> belongs to a bot or an integration, so it cannot be given to people.`);

      if (!interaction.guild.roles.cache.get(role.id)?.editable) {
        throw new medals.MedalError(`I cannot manage <@&${role.id}>: it is above my highest role, or I lack the Manage Roles permission.`);
      }
    }

    roleIds.push(role.id);
  }

  return roleIds;
}

function rolesText(medal) {
  return medal.roleIds.length > 0 ? medal.roleIds.map((id) => `<@&${id}>`).join(' ') : 'none';
}

async function create(interaction, clan) {
  const medal = await medals.createMedal(clan, interaction.user.id, {
    name: interaction.options.getString('name', true),
    description: interaction.options.getString('description'),
    emoji: interaction.options.getString('emoji'),
    roleIds: rolesFrom(interaction, CREATE_ROLE_OPTIONS, { mustManage: true }),
  });

  return reply(
    interaction,
    [
      `Medal **${medals.medalLabel(medal)}** created. Give it to someone with \`/medal award\`.`,
      medal.roleIds.length > 0 ? `Roles it gives: ${rolesText(medal)}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

async function edit(interaction, clan) {
  const medal = await medals.editMedal(clan, interaction.options.getString('medal', true), {
    name: interaction.options.getString('name'),
    description: interaction.options.getString('description'),
    emoji: interaction.options.getString('emoji'),
    addRoleIds: rolesFrom(interaction, ADD_ROLE_OPTIONS, { mustManage: true }),
    removeRoleIds: rolesFrom(interaction, REMOVE_ROLE_OPTIONS, { mustManage: false }),
  });

  return reply(
    interaction,
    [
      `Medal updated: **${medals.medalLabel(medal)}**`,
      `Description: ${medal.description ?? 'none'}`,
      `Roles it gives: ${rolesText(medal)}`,
    ].join('\n'),
  );
}

async function remove(interaction, clan) {
  const medal = await medals.findMedal(clan, interaction.options.getString('medal', true));

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`medal:delete:${medal.id}`).setLabel('Delete').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`medal:cancel:${medal.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );

  const holders = medal.awardCount === 1 ? '1 player holds it' : `${medal.awardCount} players hold it`;

  return interaction.reply({
    content: `Delete the medal **${medals.medalLabel(medal)}**? ${holders}, and they will lose it. Roles they already have are not removed.`,
    components: [buttons],
    flags: MessageFlags.Ephemeral,
  });
}

async function award(interaction, clan) {
  const { medal, target, reason } = await medals.awardMedal({
    clan,
    executor: { discordId: interaction.user.id },
    medalId: interaction.options.getString('medal', true),
    reason: interaction.options.getString('reason'),
    ...targetOptions(interaction),
  });

  // The medal is given. The roles and the announcement are a bonus that never undoes it.
  const roles = await giveMedalRoles(interaction.client, clan, { robloxUserId: Number(target.id), medal });

  await reply(interaction, [`**${target.name}** was awarded **${medals.medalLabel(medal)}**.`, ...summarizeRoles(roles, 'give')].join('\n'));

  await announceMedal(interaction.client, clan, {
    medal,
    username: target.name,
    robloxUserId: target.id,
    awardedBy: interaction.user.id,
    reason,
  });
}

async function unaward(interaction, clan) {
  const { medal, target } = await medals.unawardMedal({
    clan,
    executor: { discordId: interaction.user.id },
    medalId: interaction.options.getString('medal', true),
    ...targetOptions(interaction),
  });

  const roles = await takeMedalRoles(interaction.client, clan, { robloxUserId: Number(target.id), medal });

  return reply(
    interaction,
    [`**${medals.medalLabel(medal)}** was taken back from **${target.name}**.`, ...summarizeRoles(roles, 'take')].join('\n'),
  );
}

async function list(interaction, clan) {
  const all = await medals.listMedals(clan);

  if (all.length === 0) return reply(interaction, 'This clan has no medals yet. Use `/medal create`.');

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`Medals — ${clan.name}`)
    .addFields(
      all.map((medal) => ({
        name: medals.medalLabel(medal).slice(0, 256),
        value: [`${medal.description ?? 'No description'}`, `Held by: ${medal.awardCount}`, medal.roleIds.length > 0 ? `Gives: ${rolesText(medal)}` : null]
          .filter(Boolean)
          .join('\n')
          .slice(0, 1024),
        inline: true,
      })),
    );

  return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}

async function show(interaction, clan) {
  const { username, discordUserId } = targetOptions(interaction);

  // Without options, show the medals of whoever ran the command.
  const { target, awards } = await medals.playerMedals({
    clan,
    username,
    discordUserId: username || discordUserId ? discordUserId : interaction.user.id,
  });

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(`Medals — ${target.name}`)
    .setDescription(awards.length === 0 ? 'No medals yet.' : `${awards.length} medal(s), newest first.`);

  for (const entry of awards) {
    const lines = [`<t:${Math.floor(entry.awardedAt.getTime() / 1000)}:D> • by <@${entry.awardedBy}>`];

    if (entry.reason) lines.push(`Reason: ${entry.reason.slice(0, 300)}`);

    embed.addFields({ name: medals.medalLabel(entry).slice(0, 256), value: lines.join('\n') });
  }

  return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}

const handlers = { create, edit, delete: remove, award, unaward, list, show };

// list and show are open to everyone. The rest need a permission granted with /permissions.
const REQUIRED_PERMISSIONS = {
  create: ['medal.create'],
  edit: ['medal.edit'],
  delete: ['medal.edit'],
  award: ['medal.award'],
  unaward: ['medal.unaward'],
};

// These look up a Roblox username, which can take a moment, so the reply is deferred first.
const DEFERRED_SUBCOMMANDS = new Set(['award', 'unaward']);

const medalOption = (description) => (option) => option.setName('medal').setDescription(description).setRequired(true).setAutocomplete(true);
const usernameOption = (option) =>
  option.setName('username').setDescription('Roblox username. Give this or a Discord user.').setMinLength(3).setMaxLength(20);
const userOption = (option) => option.setName('user').setDescription('Or a Discord user who linked their Roblox account.');
const roleOption = (name, description) => (option) => option.setName(name).setDescription(description);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('medal')
    .setDescription('Manage and award the medals of the clan.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Creates a medal.')
        .addStringOption((option) => option.setName('name').setDescription('Name of the medal.').setRequired(true).setMaxLength(32))
        .addStringOption((option) => option.setName('description').setDescription('What the medal is for.').setMaxLength(200))
        .addStringOption((option) => option.setName('emoji').setDescription('An emoji for the medal.').setMaxLength(64))
        .addRoleOption(roleOption('role', 'A role given to whoever receives this medal.')),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('edit')
        .setDescription('Changes a medal.')
        .addStringOption(medalOption('The medal to edit.'))
        .addStringOption((option) => option.setName('name').setDescription('New name.').setMaxLength(32))
        .addStringOption((option) => option.setName('description').setDescription('New description. Type off to remove it.').setMaxLength(200))
        .addStringOption((option) => option.setName('emoji').setDescription('New emoji. Type off to remove it.').setMaxLength(64))
        .addRoleOption(roleOption('add_role', 'A role to add to the roles this medal gives.'))
        .addRoleOption(roleOption('remove_role', 'A role to stop giving with this medal.')),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('delete').setDescription('Deletes a medal and takes it from everyone.').addStringOption(medalOption('The medal to delete.')),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('award')
        .setDescription('Gives a medal to a player, and the roles of the medal if they are in this server.')
        .addStringOption(medalOption('The medal to give.'))
        .addStringOption(usernameOption)
        .addUserOption(userOption)
        .addStringOption((option) => option.setName('reason').setDescription('Why. Shown in the announcement.').setMaxLength(300)),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('unaward')
        .setDescription('Takes a medal back from a player, and the roles of the medal.')
        .addStringOption(medalOption('The medal to take back.'))
        .addStringOption(usernameOption)
        .addUserOption(userOption),
    )
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('Shows the medals of the clan.'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('show')
        .setDescription('Shows the medals a player holds (yours by default).')
        .addStringOption(usernameOption)
        .addUserOption(userOption),
    ),

  // Suggests the clan's medals while the user types the "medal" option. The chosen value is the medal ID.
  async autocomplete(interaction) {
    const { clan } = await resolveClan(interaction);

    if (!clan) return interaction.respond([]);

    const typed = interaction.options.getFocused().toLowerCase();
    const all = await medals.listMedals(clan);

    return interaction.respond(
      all
        .map((medal) => ({ name: medals.medalLabel(medal).slice(0, 100), value: medal.id }))
        .filter((choice) => choice.name.toLowerCase().includes(typed))
        .slice(0, 25),
    );
  },

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const required = REQUIRED_PERMISSIONS[subcommand];
    const { clan, error } = required ? await resolveClanWithPermission(interaction, required) : await resolveClan(interaction);

    if (error) return reply(interaction, error);

    if (DEFERRED_SUBCOMMANDS.has(subcommand)) await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      return await handlers[subcommand](interaction, clan);
    } catch (caught) {
      if (caught instanceof medals.MedalError || caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
