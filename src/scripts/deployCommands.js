const { REST, Routes } = require('discord.js');
const config = require('../config');
const { loadCommandModules } = require('../bot/loadCommands');

async function deploy() {
  const body = loadCommandModules().map((command) => command.data.toJSON());
  const rest = new REST().setToken(config.discord.token);

  // Guild commands update instantly. Global commands can take a while to propagate.
  const { clientId, guildId } = config.discord;
  const route = guildId
    ? Routes.applicationGuildCommands(clientId, guildId)
    : Routes.applicationCommands(clientId);

  console.log(`[deploy] Registering ${body.length} command(s) (${guildId ? 'guild' : 'global'})...`);
  const registered = await rest.put(route, { body });
  console.log(`[deploy] Successfully registered ${registered.length} command(s).`);
}

deploy().catch((error) => {
  console.error('[deploy] Failed:', error);
  process.exitCode = 1;
});
