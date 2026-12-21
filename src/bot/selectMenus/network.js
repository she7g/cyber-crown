const { MessageFlags } = require('discord.js');
const networks = require('../../services/networks');
const { resolveOwnedClan } = require('../resolveClan');
const { buildFeaturesPanel } = require('../panels/networkFeaturesPanel');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'net',

  // The features picked in the menu replace everything the clan took part in.
  async execute(interaction) {
    const [, action, networkId] = interaction.customId.split(':');

    if (action !== 'features') return deny(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return deny(interaction, error);

    try {
      const { network, features } = await networks.setFeatures(clan, networkId, interaction.values);

      return interaction.update(buildFeaturesPanel(network, features));
    } catch (caught) {
      if (caught instanceof networks.NetworkError) return deny(interaction, caught.message);
      throw caught;
    }
  },
};
