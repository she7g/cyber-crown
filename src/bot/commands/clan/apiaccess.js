const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const { resolveOwnedClan } = require('../../resolveClan');
const { buildApiAccessPanel } = require('../../panels/apiAccessPanel');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('apiaccess')
    .setDescription('Owner only: choose what the API key of the clan is allowed to do.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    return interaction.reply({ ...buildApiAccessPanel(clan), flags: MessageFlags.Ephemeral });
  },
};
