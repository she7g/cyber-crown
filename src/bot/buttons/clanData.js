const {
  ActionRowBuilder,
  AttachmentBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const clanData = require('../../services/clanData');
const { resolveOwnedClan } = require('../resolveClan');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// Sends the file only to the person who pressed the button (the reply is ephemeral).
async function exportData(interaction, clan) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const { buffer, filename, counts } = await clanData.exportClanData({ clan, exportedBy: interaction.user.id });

    const summary = Object.entries(counts)
      .filter(([, total]) => total > 0)
      .map(([name, total]) => `${name}: ${total}`)
      .join(', ');

    return await interaction.editReply({
      content: ['Here is a copy of all the data of the clan.', summary ? `Contents: ${summary}.` : null].filter(Boolean).join('\n'),
      files: [new AttachmentBuilder(buffer, { name: filename })],
    });
  } catch (error) {
    if (error instanceof clanData.ClanDataError) return interaction.editReply({ content: error.message });
    throw error;
  }
}

// Deleting asks for the name of the clan in a window. The deletion itself happens when it is sent (modals/clanData.js).
function askToDelete(interaction, clan) {
  const modal = new ModalBuilder()
    .setCustomId('clandatadelete')
    .setTitle('Delete all the data of the clan')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('confirm')
          .setLabel('Type the name of the clan to confirm')
          .setPlaceholder(clan.name.slice(0, 100))
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100),
      ),
    );

  return interaction.showModal(modal);
}

const handlers = { export: exportData, delete: askToDelete };

module.exports = {
  prefix: 'clandata',

  // The buttons of /clan data. Only the owner of the clan can use them.
  async execute(interaction) {
    const [, action] = interaction.customId.split(':');
    const handler = handlers[action];

    if (!handler) return reply(interaction, 'This button is not valid anymore.');

    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return reply(interaction, error);

    return handler(interaction, clan);
  },
};
