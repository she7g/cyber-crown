const { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder } = require('discord.js');
const { NETWORK_FEATURES } = require('../../services/networks');

const LABELS = new Map(NETWORK_FEATURES.map((feature) => [feature.key, feature.label]));

// The message shown by /network features: what the clan takes part in, and a menu to change it.
// Picking in the menu replaces the whole list.
function buildFeaturesPanel(network, features) {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Network: ${network.name}`)
    .setDescription('Choose what your clan takes part in. A feature only works between clans that both turned it on.')
    .addFields(
      {
        name: 'Your clan takes part in',
        value: features.length > 0 ? features.map((key) => `• ${LABELS.get(key) ?? key}`).join('\n') : 'Nothing yet',
      },
      ...NETWORK_FEATURES.map((feature) => ({ name: feature.label, value: feature.description })),
    );

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`net:features:${network.id}`)
    .setPlaceholder('Select what your clan takes part in')
    .setMinValues(0)
    .setMaxValues(NETWORK_FEATURES.length)
    .addOptions(
      NETWORK_FEATURES.map((feature) => ({
        label: feature.label,
        value: feature.key,
        description: feature.description,
        default: features.includes(feature.key),
      })),
    );

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

module.exports = { buildFeaturesPanel };
