const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../../../services/moderation');
const { formatDuration } = require('../../../services/duration');
const { resolveClanWithPermission } = require('../../resolveClan');

const TYPE_LABELS = {
  gameban: 'Game ban',
  gameunban: 'Game unban',
  discordban: 'Discord ban',
  discordunban: 'Discord unban',
  mute: 'Mute',
  unmute: 'Unmute',
  globalban: 'Global ban',
  globalunban: 'Global unban',
};

// Only these types last for a set time.
const TIMED_TYPES = new Set(['gameban', 'mute', 'globalban']);

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function describeEntry(entry, ownClanId) {
  const lines = [`By <@${entry.moderatorDiscordId}> • <t:${Math.floor(entry.createdAt.getTime() / 1000)}:R>`];

  // Entries from other clans of the network, or started by another clan, say so.
  if (entry.clanId !== ownClanId) lines.push(`Clan: ${entry.clanName}`);
  if (entry.sourceClanName && entry.sourceClanId !== entry.clanId) lines.push(`Started by: ${entry.sourceClanName}`);

  if (entry.universeId) lines.push(`Game: ${entry.universeId}`);
  if (TIMED_TYPES.has(entry.type)) lines.push(`Duration: ${formatDuration(entry.durationSeconds)}`);
  if (entry.privateReason) lines.push(`Reason: ${entry.privateReason.slice(0, 300)}`);

  return lines.join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('punishments')
    .setDescription('Shows the punishment history of a person in this clan.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option.setName('username').setDescription('Roblox username of the person.').setMinLength(3).setMaxLength(20),
    )
    .addUserOption((option) =>
      option.setName('user').setDescription('Or a Discord user. If both are given, this one is used.'),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClanWithPermission(interaction, ['punishments.view']);

    if (error) return reply(interaction, error);

    const username = interaction.options.getString('username');
    const discordUser = interaction.options.getUser('user');

    if (!username && !discordUser) return reply(interaction, 'Give a Roblox username or pick a Discord user.');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { name, entries } = await moderation.history({
        clan,
        username: username?.trim(),
        discordUser: discordUser ?? undefined,
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`Punishments — ${name}`)
        .setDescription(entries.length === 0 ? 'No punishments recorded for this person.' : 'The 10 most recent, newest first.');

      for (const entry of entries) {
        embed.addFields({ name: `#${entry.id} • ${TYPE_LABELS[entry.type] ?? entry.type}`, value: describeEntry(entry, clan.id) });
      }

      return await interaction.editReply({ embeds: [embed] });
    } catch (caught) {
      if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
      throw caught;
    }
  },
};
