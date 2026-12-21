const { MessageFlags } = require('discord.js');
const clanData = require('../../services/clanData');
const { resolveOwnedClan } = require('../resolveClan');

module.exports = {
  prefix: 'clandatadelete',

  // The window of the Delete Data button. The owner must type the name of the clan, and then everything is deleted.
  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      await clanData.deleteClanData({ clan, confirmation: interaction.fields.getTextInputValue('confirm') });

      return await interaction.editReply({
        content: `All the data of **${clan.name}** was deleted. This server has no clan now: \`/clan create\` registers it again.`,
      });
    } catch (caught) {
      if (caught instanceof clanData.ClanDataError) return interaction.editReply({ content: caught.message });
      throw caught;
    }
  },
};
