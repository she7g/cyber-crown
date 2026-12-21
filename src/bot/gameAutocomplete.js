const universesRepo = require('../database/repositories/universes');
const { resolveClan } = require('./resolveClan');

// Suggests the games linked to the clan while the user types the "game" option. The value is the universe ID.
async function autocompleteGames(interaction) {
  const { clan } = await resolveClan(interaction);

  if (!clan) return interaction.respond([]);

  const typed = interaction.options.getFocused().toLowerCase();
  const games = await universesRepo.listUniverses(clan.id);

  return interaction.respond(
    games
      .map((game) => ({ name: `${game.name ?? 'Game'} (${game.universeId})`.slice(0, 100), value: String(game.universeId) }))
      .filter((choice) => choice.name.toLowerCase().includes(typed))
      .slice(0, 25),
  );
}

module.exports = { autocompleteGames };
