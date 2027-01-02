const { MessageFlags } = require('discord.js');
const clansRepo = require('../../database/repositories/clans');
const { EXPLANATIONS } = require('../panels/clanPanel');
const { resolveClanWithPermission } = require('../resolveClan');
const { renderClanPanel } = require('../clanPanelData');

// Where each menu of the panel saves its choice.
const COLUMNS = { channel: 'log_channel_id', announce: 'announce_channel_id', events: 'events_role_id' };

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'clanpanel',

  // The menus of /clan info: "See info" explains a line, and the others save a channel or a role.
  async execute(interaction) {
    const [, action] = interaction.customId.split(':');

    if (action === 'info') {
      const item = EXPLANATIONS.find((explanation) => explanation.value === interaction.values[0]);

      return reply(interaction, item ? `**${item.label}**: ${item.text}` : 'There is nothing to show for that.');
    }

    const column = COLUMNS[action];

    if (!column) return reply(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['clan.manage']);

    if (error) return reply(interaction, error);

    // Nothing selected clears the setting.
    const value = interaction.values[0] ?? null;

    if (action === 'events' && value === interaction.guildId) return reply(interaction, '@everyone cannot be the events role.');

    await interaction.deferUpdate();

    const updated = await clansRepo.setSetting(clan.id, column, value);

    return interaction.editReply(await renderClanPanel(updated, interaction.guild, { canManage: true }));
  },
};
