const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const permissionsRepo = require('../../../database/repositories/permissions');
const ranksRepo = require('../../../database/repositories/ranks');
const { PERMISSIONS, getPermission, describeGrants } = require('../../../services/permissions');
const { rankLabel } = require('../../../services/experience');
const { resolveOwnedClan } = require('../../resolveClan');
const { buildPermissionPanel } = require('../../panels/permissionPanel');

async function list(interaction, clan) {
  const grants = await permissionsRepo.listGrants(clan.id);
  const rankNames = new Map((await ranksRepo.listRanks(clan.id)).map((rank) => [rank.id, rankLabel(rank)]));

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Permissions — ${clan.name}`)
    .setDescription('The clan owner always has every permission. Use `/permissions edit` to choose who else has each one.')
    .addFields(
      PERMISSIONS.map((permission) => ({
        name: permission.active ? permission.key : `${permission.key} (not used yet)`,
        value: describeGrants(grants.filter((grant) => grant.permission === permission.key), 'Owner only', rankNames),
        inline: true,
      })),
    );

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function edit(interaction, clan) {
  const permission = getPermission(interaction.options.getString('permission', true));
  const grants = await permissionsRepo.getGrantsFor(clan.id, [permission.key]);
  const ranks = await ranksRepo.listRanks(clan.id);

  return interaction.reply({
    ...buildPermissionPanel(permission, grants, interaction.guild, ranks),
    flags: MessageFlags.Ephemeral,
  });
}

const handlers = { list, edit };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('permissions')
    .setDescription('Owner only: choose who can use each action of the clan.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((subcommand) =>
      subcommand.setName('list').setDescription('Shows who has each permission.'),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('edit')
        .setDescription('Pick the roles, members and clan ranks who have a permission.')
        .addStringOption((option) =>
          option
            .setName('permission')
            .setDescription('The permission to change.')
            .setRequired(true)
            .addChoices(...PERMISSIONS.map((permission) => ({ name: permission.key, value: permission.key }))),
        ),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveOwnedClan(interaction);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    return handlers[interaction.options.getSubcommand()](interaction, clan);
  },
};
