const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Checks if the bot is alive and shows its latency.'),

  async execute(interaction) {
    await interaction.reply(`Pong! WebSocket latency: ${interaction.client.ws.ping}ms`);
  },
};
