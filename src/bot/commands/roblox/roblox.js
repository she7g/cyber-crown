const {
  ActionRowBuilder,
  InteractionContextType,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const clansRepo = require('../../../database/repositories/clans');
const universesRepo = require('../../../database/repositories/universes');
const secrets = require('../../../services/secrets');
const { resolveOwnedClan } = require('../../resolveClan');

const MAX_GAMES = 20;

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function describeGame(game) {
  return `${game.name ?? 'Game'} — universe ${game.universeId}`;
}

// Opens a form, so the key never appears in the chat or in a command log.
async function key(interaction) {
  if (!secrets.isConfigured()) {
    return reply(interaction, 'The bot cannot store keys yet: the bot owner must set a valid `ENCRYPTION_KEY` in the `.env` file.');
  }

  const modal = new ModalBuilder()
    .setCustomId('roblox:key')
    .setTitle('Roblox API key')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('apikey')
          .setLabel('Open Cloud API key')
          .setPlaceholder('Paste the key created in the Creator Hub')
          .setStyle(TextInputStyle.Paragraph)
          .setMinLength(20)
          .setMaxLength(4000)
          .setRequired(true),
      ),
    );

  return interaction.showModal(modal);
}

async function removeKey(interaction, clan) {
  await clansRepo.setRobloxKey(clan.id, null);

  return reply(interaction, 'The Roblox API key was removed. Bans and other Roblox actions are off until a new key is set.');
}

async function status(interaction, clan) {
  const [encrypted, games] = await Promise.all([clansRepo.getRobloxKey(clan.id), universesRepo.listUniverses(clan.id)]);

  return reply(
    interaction,
    [
      `**Roblox settings of ${clan.name}**`,
      `API key: ${encrypted ? 'set (stored encrypted)' : 'not set'}`,
      `Encryption: ${secrets.isConfigured() ? 'ready' : 'not configured (ENCRYPTION_KEY is missing)'}`,
      `Linked games: ${games.length}`,
      ...games.map((game) => `• ${describeGame(game)}`),
    ].join('\n'),
  );
}

async function gamesAdd(interaction, clan) {
  const universeId = interaction.options.getInteger('universe_id', true);
  const name = interaction.options.getString('name');
  const games = await universesRepo.listUniverses(clan.id);

  if (games.length >= MAX_GAMES) return reply(interaction, `A clan can have at most ${MAX_GAMES} games.`);

  const added = await universesRepo.addUniverse(clan.id, universeId, name);

  return reply(interaction, added ? `Game ${universeId} linked.` : `Game ${universeId} was already linked.`);
}

async function gamesRemove(interaction, clan) {
  const universeId = interaction.options.getInteger('universe_id', true);
  const removed = await universesRepo.removeUniverse(clan.id, universeId);

  return reply(interaction, removed ? `Game ${universeId} is no longer linked.` : `Game ${universeId} is not linked to this clan.`);
}

async function gamesList(interaction, clan) {
  const games = await universesRepo.listUniverses(clan.id);

  if (games.length === 0) return reply(interaction, 'No game is linked yet. Use `/roblox games add`.');

  return reply(interaction, [`**Games of ${clan.name}**`, ...games.map((game) => `• ${describeGame(game)}`)].join('\n'));
}

const handlers = {
  key,
  'remove-key': removeKey,
  status,
  'games:add': gamesAdd,
  'games:remove': gamesRemove,
  'games:list': gamesList,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('roblox')
    .setDescription('Owner only: the Roblox key and the games of this clan.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand.setName('key').setDescription('Set the Roblox Open Cloud API key of this clan.'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('remove-key').setDescription('Remove the stored Roblox API key.'),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('status').setDescription('Shows whether the key is set and which games are linked.'),
    )
    .addSubcommandGroup((group) =>
      group
        .setName('games')
        .setDescription('The games (Roblox universes) where bans are applied.')
        .addSubcommand((subcommand) =>
          subcommand
            .setName('add')
            .setDescription('Links a game. Use the universe ID, not the place ID.')
            .addIntegerOption((option) =>
              option.setName('universe_id').setDescription('Universe ID of the game (see the Creator Hub).').setRequired(true).setMinValue(1),
            )
            .addStringOption((option) =>
              option.setName('name').setDescription('A name to recognise the game.').setMaxLength(50),
            ),
        )
        .addSubcommand((subcommand) =>
          subcommand
            .setName('remove')
            .setDescription('Unlinks a game.')
            .addIntegerOption((option) =>
              option.setName('universe_id').setDescription('Universe ID of the game.').setRequired(true).setMinValue(1),
            ),
        )
        .addSubcommand((subcommand) => subcommand.setName('list').setDescription('Lists the linked games.')),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return reply(interaction, error);

    const group = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand();

    return handlers[group ? `${group}:${subcommand}` : subcommand](interaction, clan);
  },
};
