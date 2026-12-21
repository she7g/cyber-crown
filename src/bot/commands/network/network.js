const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const networksRepo = require('../../../database/repositories/networks');
const networks = require('../../../services/networks');
const { resolveClan, resolveOwnedClan } = require('../../resolveClan');
const { buildFeaturesPanel } = require('../../panels/networkFeaturesPanel');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

const networkOption = (option) =>
  option.setName('network').setDescription('The network, if your clan is in more than one.').setAutocomplete(true);

const groupOption = (option) =>
  option.setName('group_id').setDescription('Roblox group ID of the clan.').setRequired(true).setMinValue(1);

async function create(interaction, clan) {
  const network = await networks.createNetwork(clan, interaction.options.getString('name', true));

  return reply(
    interaction,
    `Network **${network.name}** created. Choose what your clan takes part in with \`/network features\`, then invite other clans with \`/network invite\`.`,
  );
}

async function invite(interaction, clan) {
  const network = await networks.resolveNetwork(clan, interaction.options.getString('network'));
  const target = await networks.invite(clan, network, interaction.options.getInteger('group_id', true), interaction.user.id);

  return reply(interaction, `**${target.name}** was invited to **${network.name}**. Its owner accepts with \`/network join\`.`);
}

async function invites(interaction, clan) {
  const pending = await networks.listInvites(clan);

  if (pending.length === 0) return reply(interaction, 'Your clan has no pending invitations.');

  return reply(
    interaction,
    ['**Pending invitations**', ...pending.map((item) => `• ${item.networkName}`), 'Accept one with `/network join`.'].join('\n'),
  );
}

async function join(interaction, clan) {
  const network = await networks.join(clan, interaction.options.getString('network', true));

  return reply(interaction, `Your clan joined **${network.name}**. It takes part in nothing yet: choose with \`/network features\`.`);
}

async function leave(interaction, clan) {
  const network = await networks.resolveNetwork(clan, interaction.options.getString('network'));
  const { disbanded } = await networks.leave(clan, network);

  return reply(interaction, disbanded ? `**${network.name}** was closed because you were its last member.` : `Your clan left **${network.name}**.`);
}

async function kick(interaction, clan) {
  const network = await networks.resolveNetwork(clan, interaction.options.getString('network'));
  const target = await networks.kick(clan, network, interaction.options.getInteger('group_id', true));

  return reply(interaction, `**${target.name}** was removed from **${network.name}**.`);
}

async function info(interaction, clan) {
  const network = await networks.resolveNetwork(clan, interaction.options.getString('network'));
  const { members } = await networks.info(network);

  const owner = members.find((member) => member.clanId === network.ownerClanId);
  const appeal = network.appealGuildId ? members.find((member) => member.guildId === network.appealGuildId) : null;
  const labels = new Map(networks.NETWORK_FEATURES.map((feature) => [feature.key, feature.label]));

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Network: ${network.name}`)
    .setDescription([`Created by **${owner ? owner.name : 'unknown'}**`, `Appeal server: ${appeal ? `**${appeal.name}**` : 'not set'}`].join('\n'))
    .addFields(
      members.slice(0, 25).map((member) => ({
        name: member.name,
        value: member.features.length > 0 ? member.features.map((key) => labels.get(key) ?? key).join(', ') : 'Takes part in nothing yet',
        inline: true,
      })),
    );

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function features(interaction, clan) {
  const network = await networks.resolveNetwork(clan, interaction.options.getString('network'));

  return interaction.reply({ ...buildFeaturesPanel(network, network.features), flags: MessageFlags.Ephemeral });
}

async function appeal(interaction, clan) {
  const network = await networks.resolveNetwork(clan, interaction.options.getString('network'));
  const target = await networks.setAppeal(clan, network, interaction.options.getInteger('group_id'));

  return reply(
    interaction,
    target
      ? `The server of **${target.name}** is now the appeal server of **${network.name}**. Global bans will not reach it.`
      : `**${network.name}** has no appeal server now.`,
  );
}

const handlers = { create, invite, invites, join, leave, kick, info, features, appeal };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('network')
    .setDescription('Owner only: link your clan with other clans and choose what you share.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('create')
        .setDescription('Creates a network with your clan in it.')
        .addStringOption((option) => option.setName('name').setDescription('Name of the network.').setRequired(true).setMaxLength(32)),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('invite').setDescription('Invites another clan to the network.').addIntegerOption(groupOption).addStringOption(networkOption),
    )
    .addSubcommand((subcommand) => subcommand.setName('invites').setDescription('Shows the invitations your clan received.'))
    .addSubcommand((subcommand) =>
      subcommand
        .setName('join')
        .setDescription('Accepts an invitation.')
        .addStringOption((option) =>
          option.setName('network').setDescription('The network that invited your clan.').setRequired(true).setAutocomplete(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('leave').setDescription('Takes your clan out of the network.').addStringOption(networkOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('kick').setDescription('Removes a clan from the network.').addIntegerOption(groupOption).addStringOption(networkOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('info').setDescription('Shows the clans of the network and what each takes part in.').addStringOption(networkOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('features').setDescription('Choose what your clan takes part in.').addStringOption(networkOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('appeal')
        .setDescription('Picks the appeal server, which global bans never reach. Leave empty to remove it.')
        .addIntegerOption((option) =>
          option.setName('group_id').setDescription('Roblox group ID of the member whose server is the appeal server.').setMinValue(1),
        )
        .addStringOption(networkOption),
    ),

  // Suggests the networks of the clan (or, for /network join, the networks that invited it).
  async autocomplete(interaction) {
    const { clan } = await resolveClan(interaction);

    if (!clan) return interaction.respond([]);

    const typed = interaction.options.getFocused().toLowerCase();

    const choices =
      interaction.options.getSubcommand() === 'join'
        ? (await networks.listInvites(clan)).map((item) => ({ name: item.networkName, value: item.networkId }))
        : (await networksRepo.listForClan(clan.id)).map((network) => ({ name: network.name, value: network.id }));

    return interaction.respond(choices.filter((choice) => choice.name.toLowerCase().includes(typed)).slice(0, 25));
  },

  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return reply(interaction, error);

    try {
      return await handlers[interaction.options.getSubcommand()](interaction, clan);
    } catch (caught) {
      if (caught instanceof networks.NetworkError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
