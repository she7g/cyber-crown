const { MessageFlags } = require('discord.js');
const typesRepo = require('../../database/repositories/eventTypes');
const events = require('../../services/events');
const { resolveClanWithPermission } = require('../resolveClan');
const { buildHostsPanel } = require('../panels/eventHostsPanel');

function deny(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

module.exports = {
  prefix: 'evt',

  // The roles and people chosen in the panel of /eventtype hosts replace who can host that event type.
  async execute(interaction) {
    const [, action, typeId] = interaction.customId.split(':');

    if (action !== 'hosts') return deny(interaction, 'This menu is not valid anymore.');

    const { clan, error } = await resolveClanWithPermission(interaction, ['event.manage']);

    if (error) return deny(interaction, error);

    const roleIds = [...interaction.roles.values()].filter((role) => role.id !== interaction.guildId).map((role) => role.id);
    const userIds = [...interaction.users.values()].filter((user) => !user.bot).map((user) => user.id);

    try {
      const type = await events.setHosts(clan, typeId, { roleIds, userIds });
      const grants = (await typesRepo.listHostGrants(clan.id)).filter((grant) => grant.eventTypeId === type.id);

      return await interaction.update(buildHostsPanel(type, grants));
    } catch (caught) {
      if (caught instanceof events.EventError) return deny(interaction, caught.message);
      throw caught;
    }
  },
};
