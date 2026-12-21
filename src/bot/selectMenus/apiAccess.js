const { MessageFlags } = require('discord.js');
const clansRepo = require('../../database/repositories/clans');
const { normalizeScopes } = require('../../services/apiScopes');
const { resolveOwnedClan } = require('../resolveClan');
const { buildApiAccessPanel } = require('../panels/apiAccessPanel');

module.exports = {
  prefix: 'apiaccess',

  // The choice made in the menu of /apiaccess replaces the access grants of the clan's API key.
  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    const updated = await clansRepo.setApiScopes(clan.id, normalizeScopes(interaction.values));

    return interaction.update(buildApiAccessPanel(updated));
  },
};
