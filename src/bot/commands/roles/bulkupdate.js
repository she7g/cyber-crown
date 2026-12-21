const {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const roleSync = require('../../../services/roleSync');
const { resolveClan } = require('../../resolveClan');

// Servers with a bulk update in progress, so two runs never overlap.
const running = new Set();

function replyPrivately(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function formatSummary(summary, startedAt) {
  const seconds = Math.round((Date.now() - startedAt) / 1000);

  return [
    `**Bulk update finished** in ${seconds}s.`,
    `Members checked: ${summary.total} (linked: ${summary.total - summary.notLinked}, not linked: ${summary.notLinked})`,
    `Updated: ${summary.updated} • Already correct: ${summary.unchanged} • Failed: ${summary.failed}`,
    `Roles added: ${summary.rolesAdded} • Roles removed: ${summary.rolesRemoved} • Nicknames changed: ${summary.nicknamesSet}`,
    summary.blacklisted > 0 ? `Blacklisted (roles removed, not updated): ${summary.blacklisted}` : null,
    summary.withSkips > 0
      ? `${summary.withSkips} member(s) had skipped changes (roles above my highest role, or members I cannot manage).`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bulkupdate')
    .setDescription('Updates the roles and nickname of many members at once.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .setContexts(InteractionContextType.Guild)
    .addRoleOption((option) => option.setName('role').setDescription('Only update members who have this role.')),

  async execute(interaction) {
    // Server admins can change who sees a command, so the permission is also checked here.
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageRoles)) {
      return replyPrivately(interaction, 'You need the Manage Roles permission to use this command.');
    }

    const { clan, error } = await resolveClan(interaction);

    if (error) return replyPrivately(interaction, error);

    if (running.has(interaction.guildId)) {
      return replyPrivately(interaction, 'A bulk update is already running in this server.');
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    running.add(interaction.guildId);
    const startedAt = Date.now();

    // Progress messages are cosmetic, so a failed edit must never stop the update.
    const onProgress = async (done, total) => {
      try {
        await interaction.editReply(`Updating members… ${done}/${total}`);
      } catch {
        // ignore
      }
    };

    try {
      const summary = await roleSync.bulkUpdate({
        guild: interaction.guild,
        clan,
        roleId: interaction.options.getRole('role')?.id,
        onProgress,
      });

      const text = formatSummary(summary, startedAt);
      console.log(`[bulkupdate] ${interaction.guildId}: ${text.replaceAll('\n', ' | ')}`);

      // The reply can no longer be edited if the update outlasted the interaction (15 minutes).
      return await interaction.editReply(text);
    } catch (caught) {
      if (caught instanceof roleSync.RoleSyncError) return interaction.editReply(caught.message);
      throw caught;
    } finally {
      running.delete(interaction.guildId);
    }
  },
};
