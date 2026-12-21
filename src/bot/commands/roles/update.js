const {
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const accountLinking = require('../../../services/accountLinking');
const roblox = require('../../../services/roblox');
const roleSync = require('../../../services/roleSync');
const bindingsRepo = require('../../../database/repositories/bindings');
const blacklistRepo = require('../../../database/repositories/blacklist');
const medalsRepo = require('../../../database/repositories/medals');
const { resolveClan } = require('../../resolveClan');

const NICKNAME_TEXT = {
  disabled: 'Disabled',
  unchanged: 'Already correct',
  set: 'Updated',
  skipped: 'Skipped',
};

function replyPrivately(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function mentionRoles(roleIds) {
  return roleIds.length > 0 ? roleIds.map((roleId) => `<@&${roleId}>`).join(' ') : 'None';
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('update')
    .setDescription('Updates the roles and nickname of a member to match their Roblox rank.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) => option.setName('user').setDescription('Member to update (default: you).')),

  async execute(interaction) {
    const { clan, error: clanError } = await resolveClan(interaction);

    if (clanError) return replyPrivately(interaction, clanError);

    const targetUser = interaction.options.getUser('user') ?? interaction.user;
    const isSelf = targetUser.id === interaction.user.id;

    if (!isSelf && !interaction.memberPermissions.has(PermissionFlagsBits.ManageRoles)) {
      return replyPrivately(interaction, 'You need the Manage Roles permission to update other members.');
    }

    const member = isSelf ? interaction.member : interaction.options.getMember('user');

    if (!member) return replyPrivately(interaction, 'That user is not in this server.');

    const link = await accountLinking.getLink(targetUser.id);

    if (!link) {
      return replyPrivately(
        interaction,
        isSelf
          ? 'Link your Roblox account first with `/link start`.'
          : `${targetUser.username} has not linked a Roblox account.`,
      );
    }

    const bindings = await bindingsRepo.listBindings(clan.id);
    const medalRoleIds = await medalsRepo.listActiveRoleIds(clan.id, link.robloxUserId);

    if (bindings.length === 0 && !clan.nicknameTemplate && medalRoleIds.length === 0) {
      return replyPrivately(
        interaction,
        'This clan has no ranks with roles or a nickname template yet. The clan owner can set them up with `/rank`.',
      );
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const startedAt = Date.now();

    try {
      await interaction.guild.members.fetchMe();
      const blacklisted = await blacklistRepo.isBlacklisted(clan.id, link.robloxUserId);
      const outcome = await roleSync.updateMember({ member, clan, bindings, link, blacklisted, medalRoleIds });

      const changed = outcome.added.length > 0 || outcome.removed.length > 0 || outcome.nickname === 'set';
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(2);

      let color = 0x95a5a6;
      if (changed) color = 0x2ecc71;
      if (outcome.skipped.length > 0) color = 0xf1c40f;

      const embed = new EmbedBuilder()
        .setColor(color)
        .setAuthor({ name: link.robloxUsername })
        .setTitle(`Result — ${seconds}s`)
        .addFields(
          { name: 'Rank', value: outcome.blacklisted ? 'Blacklisted' : `${outcome.rank.name} (${outcome.rank.rank})`, inline: true },
          { name: 'Nickname', value: NICKNAME_TEXT[outcome.nickname], inline: true },
          { name: 'Roles added', value: mentionRoles(outcome.added) },
          { name: 'Roles removed', value: mentionRoles(outcome.removed) },
        );

      if (outcome.skipped.length > 0) {
        const lines = outcome.skipped.map((item) => (item.roleId ? `<@&${item.roleId}>: ${item.reason}` : item.reason));
        embed.addFields({ name: 'Skipped', value: lines.join('\n').slice(0, 1024) });
      }

      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      if (error instanceof roblox.RobloxApiError) {
        console.error('[update]', error.message);
        return interaction.editReply('Roblox is not responding right now. Try again in a minute.');
      }
      throw error;
    }
  },
};
