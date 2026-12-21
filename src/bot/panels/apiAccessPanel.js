const { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder } = require('discord.js');
const { SCOPES } = require('../../services/apiScopes');

// The panel where the clan owner chooses what the API key may do. The menu shows what is on now.
function buildApiAccessPanel(clan) {
  const enabled = new Set(clan.apiScopes ?? []);
  const lines = SCOPES.filter((scope) => enabled.has(scope.key)).map((scope) => `✅ **${scope.label}** — ${scope.description}`);

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`API access — ${clan.name}`)
    .setDescription(
      [
        'Choose what the API key of this clan is allowed to do. A request that needs something turned off is refused.',
        'Keys are shown only once. Create a new one with `/clan regenerate-key`.',
      ].join('\n'),
    )
    .addFields({ name: 'Allowed now', value: lines.length > 0 ? lines.join('\n') : 'Nothing. The key can only check that it works.' });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('apiaccess:scopes')
    .setPlaceholder('Access grants to allow the API to use')
    .setMinValues(0)
    .setMaxValues(SCOPES.length)
    .addOptions(
      SCOPES.map((scope) => ({
        label: scope.label,
        description: scope.description,
        value: scope.key,
        default: enabled.has(scope.key),
      })),
    );

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

module.exports = { buildApiAccessPanel };
