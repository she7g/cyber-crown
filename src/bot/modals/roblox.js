const { MessageFlags } = require('discord.js');
const clansRepo = require('../../database/repositories/clans');
const secrets = require('../../services/secrets');
const { resolveOwnedClan } = require('../resolveClan');

function reply(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'roblox',

  // The form opened by /roblox key. The key goes straight into the database, encrypted.
  async execute(interaction) {
    if (interaction.customId !== 'roblox:key') return reply(interaction, 'This form is not valid anymore.');

    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return reply(interaction, error);

    const apiKey = interaction.fields.getTextInputValue('apikey').trim();

    if (!/^\S{20,}$/.test(apiKey)) {
      return reply(interaction, 'That does not look like an API key (at least 20 characters, no spaces). Nothing was saved.');
    }

    try {
      await clansRepo.setRobloxKey(clan.id, secrets.encrypt(apiKey));
    } catch (caught) {
      if (caught instanceof secrets.SecretsError) return reply(interaction, caught.message);
      throw caught;
    }

    return reply(
      interaction,
      'The Roblox API key was saved, encrypted. It cannot be shown again. Next, link a game with `/roblox games add`, then try `/gameban`.',
    );
  },
};
