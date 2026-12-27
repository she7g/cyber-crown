const { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const pointsRepo = require('../../../database/repositories/points');
const ranksRepo = require('../../../database/repositories/ranks');
const accountLinking = require('../../../services/accountLinking');
const roblox = require('../../../services/roblox');
const { buildDescription, computeProgress } = require('../../../services/experience');
const { resolveClan } = require('../../resolveClan');

function replyPrivately(interaction, content) {
  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// The reply was already deferred in public, so remove it and show the error only to the person who asked.
async function failPrivately(interaction, content) {
  await interaction.deleteReply().catch(() => {});

  return interaction.followUp({ content, flags: MessageFlags.Ephemeral });
}

// Who to show: a Roblox username (needs no link), a Discord member (needs their link), or whoever ran the command.
async function resolveTarget(interaction) {
  const username = interaction.options.getString('username');

  if (username) {
    const robloxUser = await roblox.getUserByUsername(username.trim());

    if (!robloxUser) return { error: `No Roblox account found with the username "${username.trim()}".` };

    return { robloxUserId: robloxUser.id, name: robloxUser.name };
  }

  const discordUser = interaction.options.getUser('user') ?? interaction.user;
  const link = await accountLinking.getLink(discordUser.id);

  if (!link) {
    return {
      error:
        discordUser.id === interaction.user.id
          ? 'Link your Roblox account first with `/link start`, or look someone up with the `username` option.'
          : `${discordUser.username} has not linked a Roblox account.`,
    };
  }

  return { robloxUserId: link.robloxUserId, name: link.robloxUsername };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('xp')
    .setDescription('Shows the XP of a player in this clan, with the progress to the next rank.')
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) => option.setName('user').setDescription('Member to look up (default: you).'))
    .addStringOption((option) =>
      option.setName('username').setDescription('Or a Roblox username. If given, it is used instead of the member.').setMinLength(3).setMaxLength(20),
    ),

  async execute(interaction) {
    const { clan, error } = await resolveClan(interaction);

    if (error) return replyPrivately(interaction, error);

    // Looking up a username and the Roblox rank can take a moment.
    await interaction.deferReply();

    try {
      const target = await resolveTarget(interaction);

      if (target.error) return await failPrivately(interaction, target.error);

      const [balance, ranks, groupRank, headshot] = await Promise.all([
        pointsRepo.getBalance(clan.id, target.robloxUserId),
        ranksRepo.listRanks(clan.id),
        roblox.getGroupRank(target.robloxUserId, clan.robloxGroupId).catch(() => null),
        roblox.getHeadshotUrl(target.robloxUserId),
      ]);

      const progress = computeProgress({
        ranks,
        robloxRankNumber: groupRank ? groupRank.rank : null,
        points: balance.approved,
      });

      const embed = new EmbedBuilder()
        .setColor(0x1abc9c)
        .setTitle(target.name)
        .setURL(`https://www.roblox.com/users/${target.robloxUserId}/profile`)
        .setDescription(
          buildDescription({
            pointsLabel: clan.pointsEmoji ? `${clan.pointsEmoji} ${clan.pointsLabel}` : clan.pointsLabel,
            points: balance.approved,
            pending: balance.pending,
            progress,
            fallbackRankName: groupRank?.name,
          }),
        )
        .setFooter({ text: clan.name })
        .setTimestamp();

      if (headshot) embed.setThumbnail(headshot);

      return await interaction.editReply({ embeds: [embed] });
    } catch (caught) {
      if (caught instanceof roblox.RobloxApiError) {
        console.error('[xp]', caught.message);
        return failPrivately(interaction, 'Roblox is not responding right now. Try again in a minute.');
      }
      throw caught;
    }
  },
};
