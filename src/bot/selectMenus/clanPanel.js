const { MessageFlags } = require('discord.js');
const clansRepo = require('../../database/repositories/clans');
const { EXPLANATIONS } = require('../panels/clanPanel');
const { resolveClanWithPermission } = require('../resolveClan');
const { renderClanPanel } = require('../clanPanelData');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'clanpanel',

  // The menus of /clan info: "See info" explains a line, and the channel menu saves the audit channel.
  async execute(interaction) {
    const [, action] = interaction.customId.split(':');

    if (action === 'info') {
      const item = EXPLANATIONS.find((explanation) => explanation.value === interaction.values[0]);

      return reply(interaction, item ? `**${item.label}**: ${item.text}` : 'There is nothing to show for that.');
    }

    if (action !== 'channel') return reply(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['clan.manage']);

    if (error) return reply(interaction, error);

    await interaction.deferUpdate();

    // Nothing selected turns the audit channel off.
    const updated = await clansRepo.setSetting(clan.id, 'log_channel_id', interaction.values[0] ?? null);

    return interaction.editReply(await renderClanPanel(updated, interaction.guild, { canManage: true }));
  },
};
