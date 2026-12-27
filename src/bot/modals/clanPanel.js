const { MessageFlags } = require('discord.js');
const clansRepo = require('../../database/repositories/clans');
const { SettingError, parsePointsName, parseEmoji, parseAccountAge } = require('../../services/clanSettings');
const { resolveClanWithPermission } = require('../resolveClan');
const { renderClanPanel } = require('../clanPanelData');

// Where each window saves what was typed, and how it is checked.
const FIELDS = {
  points: { column: 'points_label', parse: parsePointsName },
  emoji: { column: 'points_emoji', parse: parseEmoji },
  age: { column: 'min_account_age_days', parse: parseAccountAge },
};

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'clanpanelmodal',

  // The windows opened by the Modify buttons of /clan info.
  async execute(interaction) {
    const [, name] = interaction.customId.split(':');
    const field = FIELDS[name];

    if (!field) return deny(interaction, 'This window is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['clan.manage']);

    if (error) return deny(interaction, error);

    let value;

    try {
      value = field.parse(interaction.fields.getTextInputValue('value'));
    } catch (caught) {
      if (caught instanceof SettingError) return deny(interaction, caught.message);
      throw caught;
    }

    await interaction.deferUpdate();

    const updated = await clansRepo.setSetting(clan.id, field.column, value);

    return interaction.editReply(await renderClanPanel(updated, interaction.guild, { canManage: true }));
  },
};
