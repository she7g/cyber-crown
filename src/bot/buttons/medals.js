const { MessageFlags } = require('discord.js');
const medals = require('../../services/medals');
const { resolveClanWithPermission } = require('../resolveClan');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'medal',

  // The Delete and Cancel buttons shown by /medal delete.
  async execute(interaction) {
    const [, action, medalId] = interaction.customId.split(':');

    if (action === 'cancel') {
      return interaction.update({ content: 'Cancelled.', components: [] });
    }

    if (action !== 'delete') return deny(interaction, 'This button is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['medal.edit']);

    if (error) return deny(interaction, error);

    try {
      await medals.deleteMedal(clan, medalId);

      return interaction.update({ content: 'Medal deleted.', components: [] });
    } catch (caught) {
      if (caught instanceof medals.MedalError) return deny(interaction, caught.message);
      throw caught;
    }
  },
};
