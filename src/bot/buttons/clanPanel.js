const { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const clansRepo = require('../../database/repositories/clans');
const { resolveClanWithPermission } = require('../resolveClan');
const { renderClanPanel } = require('../clanPanelData');

// The settings that are typed in a window. The window is handled in modals/clanPanel.js.
const MODALS = {
  points: { title: 'XP Name', label: 'What are the points called?', max: 32, current: (clan) => clan.pointsLabel },
  emoji: { title: 'XP Emoji', label: 'One emoji, or off to remove it', max: 64, current: (clan) => clan.pointsEmoji ?? '' },
  age: { title: 'Minimum Account Age', label: 'Days (0 turns it off)', max: 4, current: (clan) => String(clan.minAccountAgeDays ?? 0) },
};
// The lines edited with a menu under them instead of a window.
const MENU_ACTIONS = ['channel', 'announce', 'events'];
const ACTIONS = new Set([...Object.keys(MODALS), 'reason', ...MENU_ACTIONS]);

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function buildModal(action, clan) {
  const { title, label, max, current } = MODALS[action];
  const input = new TextInputBuilder().setCustomId('value').setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max);
  const value = current(clan);

  if (value) input.setValue(value);

  return new ModalBuilder().setCustomId(`clanpanelmodal:${action}`).setTitle(title).addComponents(new ActionRowBuilder().addComponents(input));
}

module.exports = {
  prefix: 'clanpanel',

  // The Modify buttons of /clan info.
  async execute(interaction) {
    const [, action] = interaction.customId.split(':');

    if (!ACTIONS.has(action)) return deny(interaction, 'This button is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['clan.manage']);

    if (error) return deny(interaction, error);

    if (MODALS[action]) return interaction.showModal(buildModal(action, clan));

    await interaction.deferUpdate();

    const updated = action === 'reason' ? await clansRepo.setSetting(clan.id, 'reason_required', !clan.reasonRequired) : clan;

    return interaction.editReply(
      await renderClanPanel(updated, interaction.guild, { canManage: true, editing: MENU_ACTIONS.includes(action) ? action : undefined }),
    );
  },
};
