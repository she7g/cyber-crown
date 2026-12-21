const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const typesRepo = require('../../../database/repositories/eventTypes');
const events = require('../../../services/events');
const { resolveClan, resolveClanWithPermission } = require('../../resolveClan');
const { buildHostsPanel } = require('../../panels/eventHostsPanel');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function describe(type, clan) {
  return `${type.defaultLengthMinutes} minutes • ${type.points > 0 ? `${type.points} ${clan.pointsLabel} per attendee` : 'no points'}`;
}

async function create(interaction, clan) {
  const type = await events.createType(clan, {
    name: interaction.options.getString('name', true),
    description: interaction.options.getString('description'),
    lengthMinutes: interaction.options.getInteger('length') ?? undefined,
    points: interaction.options.getInteger('points') ?? undefined,
  });

  return reply(
    interaction,
    `Event type **${type.name}** created (${describe(type, clan)}). Choose who can host it with \`/eventtype hosts\`.`,
  );
}

async function edit(interaction, clan) {
  const type = await events.editType(clan, interaction.options.getString('event_type', true), {
    name: interaction.options.getString('name'),
    description: interaction.options.getString('description'),
    lengthMinutes: interaction.options.getInteger('length'),
    points: interaction.options.getInteger('points'),
  });

  return reply(interaction, `Event type updated: **${type.name}** (${describe(type, clan)}).`);
}

async function remove(interaction, clan) {
  const type = await events.deleteType(clan, interaction.options.getString('event_type', true));

  return reply(interaction, `Event type **${type.name}** was deleted.`);
}

async function list(interaction, clan) {
  const types = await events.listTypes(clan);

  if (types.length === 0) return reply(interaction, 'This clan has no event types yet. Use `/eventtype create`.');

  const embed = new EmbedBuilder()
    .setColor(0x3498db)
    .setTitle(`Event types — ${clan.name}`)
    .addFields(
      types.map((type) => ({
        name: type.name.slice(0, 256),
        value: `${describe(type, clan)}${type.description ? `\n${type.description}` : ''}`.slice(0, 1024),
        inline: true,
      })),
    );

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function hosts(interaction, clan) {
  const type = await events.getType(clan, interaction.options.getString('event_type', true));
  const grants = (await typesRepo.listHostGrants(clan.id)).filter((grant) => grant.eventTypeId === type.id);

  return interaction.reply({ ...buildHostsPanel(type, grants), flags: MessageFlags.Ephemeral });
}

const handlers = { create, edit, delete: remove, list, hosts };

const typeOption = (option) =>
  option.setName('event_type').setDescription('The event type.').setRequired(true).setAutocomplete(true);
const lengthOption = (description) => (option) => option.setName('length').setDescription(description).setMinValue(5).setMaxValue(1440);
const pointsOption = (description) => (option) => option.setName('points').setDescription(description).setMinValue(0).setMaxValue(1000);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('eventtype')
    .setDescription('Manage the kinds of events of the clan, like Training or Patrol.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Creates an event type.')
        .addStringOption((option) => option.setName('name').setDescription('Name of the event type.').setRequired(true).setMaxLength(32))
        .addIntegerOption(lengthOption('Default length in minutes. Default: 60.'))
        .addIntegerOption(pointsOption('Points each attendee gets, reviewed before they count. Default: 0.'))
        .addStringOption((option) => option.setName('description').setDescription('What this kind of event is.').setMaxLength(200)),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('edit')
        .setDescription('Changes an event type.')
        .addStringOption(typeOption)
        .addStringOption((option) => option.setName('name').setDescription('New name.').setMaxLength(32))
        .addIntegerOption(lengthOption('New default length in minutes.'))
        .addIntegerOption(pointsOption('New points per attendee. 0 turns them off.'))
        .addStringOption((option) => option.setName('description').setDescription('New description. Type off to remove it.').setMaxLength(200)),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('delete').setDescription('Deletes an event type and its past events.').addStringOption(typeOption),
    )
    .addSubcommand((subcommand) => subcommand.setName('list').setDescription('Shows the event types of the clan.'))
    .addSubcommand((subcommand) =>
      subcommand.setName('hosts').setDescription('Chooses who can host an event type.').addStringOption(typeOption),
    ),

  // Suggests the clan's event types. The chosen value is the event type ID.
  async autocomplete(interaction) {
    const { clan } = await resolveClan(interaction);

    if (!clan) return interaction.respond([]);

    const typed = interaction.options.getFocused().toLowerCase();
    const types = await events.listTypes(clan);

    return interaction.respond(
      types
        .map((type) => ({ name: type.name.slice(0, 100), value: type.id }))
        .filter((choice) => choice.name.toLowerCase().includes(typed))
        .slice(0, 25),
    );
  },

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['event.manage']);

    if (error) return reply(interaction, error);

    try {
      return await handlers[interaction.options.getSubcommand()](interaction, clan);
    } catch (caught) {
      if (caught instanceof events.EventError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
