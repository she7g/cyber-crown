const fs = require('node:fs');
const path = require('node:path');
const { Collection } = require('discord.js');

const COMMANDS_DIR = path.join(__dirname, 'commands');

// Recursively lists every .js file inside the commands folder (one subfolder per category).
function readCommandFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return readCommandFiles(fullPath);
    return entry.name.endsWith('.js') ? [fullPath] : [];
  });
}

// Returns every valid command module. Shared by the bot and by the deploy script.
function loadCommandModules() {
  const commands = [];

  for (const file of readCommandFiles(COMMANDS_DIR)) {
    const command = require(file);

    if (!('data' in command) || !('execute' in command)) {
      console.warn(`[commands] Skipping ${file}: missing "data" or "execute".`);
      continue;
    }

    commands.push(command);
  }

  return commands;
}

function registerCommands(client) {
  client.commands = new Collection();

  for (const command of loadCommandModules()) {
    client.commands.set(command.data.name, command);
  }

  console.log(`[commands] Loaded ${client.commands.size} command(s).`);
}

module.exports = { loadCommandModules, registerCommands };
