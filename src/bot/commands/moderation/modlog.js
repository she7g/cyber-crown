const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderationLog = require('../../../services/moderationLog');
const { resolveClanWithPermission } = require('../../resolveClan');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('modlog')
    .setDescription('Shows the latest moderation actions of this clan.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) => option.setName('moderator').setDescription('Only the actions of this moderator.'))
    .addIntegerOption((option) =>
      option.setName('limit').setDescription('How many entries to show (default 15).').setMinValue(1).setMaxValue(25),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['punishments.view']);

    if (error) return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });

    const moderator = interaction.options.getUser('moderator');

    const entries = await moderationLog.listLog(clan, {
      actorId: moderator ? moderator.id : undefined,
      limit: interaction.options.getInteger('limit') ?? 15,
    });

    const embed = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle(`Moderation log — ${clan.name}`)
      .setDescription(entries.length === 0 ? 'Nothing recorded yet.' : `The ${entries.length} most recent, newest first.`);

    for (const entry of entries) {
      const lines = [`By ${moderationLog.actorLabel(entry.actorId)} • <t:${Math.floor(entry.createdAt.getTime() / 1000)}:R>`];

      if (entry.target) lines.push(`Target: ${entry.target}`);
      if (entry.details) lines.push(entry.details.slice(0, 300));

      embed.addFields({
        name: `#${entry.id} • ${moderationLog.actionLabel(entry.action)}`.slice(0, 256),
        value: lines.join('\n').slice(0, 1024),
      });
    }

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
