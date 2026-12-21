const fs = require('node:fs');
const path = require('node:path');
const { Collection } = require('discord.js');

// Registers the handlers for message components: buttons and select menus.
// Each file handles every component whose customId starts with its "prefix" (for example "rank:up:123").
function loadHandlers(dir) {
  const handlers = new Collection();

  if (!fs.existsSync(dir)) return handlers;

  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.js'))) {
    const handler = require(path.join(dir, file));
    handlers.set(handler.prefix, handler);
  }

  return handlers;
}

function registerButtons(client) {
  client.buttons = loadHandlers(path.join(__dirname, 'buttons'));
  client.selectMenus = loadHandlers(path.join(__dirname, 'selectMenus'));
  client.modals = loadHandlers(path.join(__dirname, 'modals'));

  console.log(
    `[components] Loaded ${client.buttons.size} button, ${client.selectMenus.size} select menu and ${client.modals.size} modal handler(s).`,
  );
}

module.exports = { registerButtons };
