const { Client, GatewayIntentBits } = require('discord.js');

// Slash commands only need the Guilds intent. Add more intents here only when a feature requires them.
const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

module.exports = client;
