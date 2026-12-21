const { InteractionContextType, MessageFlags, SlashCommandBuilder } = require('discord.js');
const moderation = require('../services/moderation');
const rankChanges = require('../services/rankChanges');
const roleSync = require('../services/roleSync');
const { rankLabel } = require('../services/experience');
const ranksRepo = require('../database/repositories/ranks');
const { isClanOwner } = require('./permissions');
const { resolveClan, resolveClanWithPermission } = require('./resolveClan');
const { announceRankChange } = require('./rankAnnouncements');

function reply(interaction, content) {
  if (interaction.deferred || interaction.replied) return interaction.editReply({ content });

  return interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

// Builds /promote and /demote, which only differ in the direction. The permission has the same name as the command.
function buildRankChangeCommand({ name, direction }) {
  const promoting = direction === 'promote';

  return {
    data: new SlashCommandBuilder()
      .setName(name)
      .setDescription(
        promoting
          ? 'Promotes a player one rank, or to a chosen rank, in the Roblox group.'
          : 'Demotes a player one rank, or to a chosen rank, in the Roblox group.',
      )
      .setContexts(InteractionContextType.Guild)
      .addStringOption((option) =>
        option.setName('username').setDescription('Roblox username. Give this or a Discord user.').setMinLength(3).setMaxLength(20),
      )
      .addUserOption((option) => option.setName('user').setDescription('Or a Discord user who linked their Roblox account.'))
      .addStringOption((option) =>
        option
          .setName('rank')
          .setDescription(promoting ? 'A rank to promote to (default: the next one).' : 'A rank to demote to (default: the previous one).')
          .setAutocomplete(true),
      )
      .addStringOption((option) => option.setName('reason').setDescription('Why. Saved in the history.').setMaxLength(300)),

    // Suggests the clan's ranks while the user types the "rank" option. The chosen value is the rank ID.
    async autocomplete(interaction) {
      const { clan } = await resolveClan(interaction);

      if (!clan) return interaction.respond([]);

      const typed = interaction.options.getFocused().toLowerCase();
      const ranks = await ranksRepo.listRanks(clan.id);

      return interaction.respond(
        ranks
          .map((rank) => ({ name: rankLabel(rank).slice(0, 100), value: rank.id }))
          .filter((choice) => choice.name.toLowerCase().includes(typed))
          .slice(0, 25),
      );
    },

    async execute(interaction) {
      const { clan, error } = await resolveClanWithPermission(interaction, [direction]);

      if (error) return reply(interaction, error);

      const username = interaction.options.getString('username');
      const discordUser = interaction.options.getUser('user');

      if (!username && !discordUser) return reply(interaction, 'Give a Roblox username or pick a Discord user.');

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      try {
        const outcome = await rankChanges.changeRank({
          clan,
          executor: { discordId: interaction.user.id, isOwner: isClanOwner(clan, interaction.user.id) },
          username: username ? username.trim() : undefined,
          discordUserId: discordUser ? discordUser.id : undefined,
          direction,
          rankId: interaction.options.getString('rank') ?? undefined,
          reason: interaction.options.getString('reason') ?? undefined,
        });

        // The rank already changed in Roblox, so a problem below must not turn this into an error.
        let roles = null;

        try {
          roles = await roleSync.applyRank({
            guild: interaction.guild,
            clan,
            robloxUserId: outcome.target.id,
            rank: { rank: outcome.to.robloxRank, name: outcome.to.name },
          });
        } catch (caught) {
          console.error(`[${name}] Could not update the Discord roles:`, caught.message);
        }

        await announceRankChange(interaction.client, clan, {
          kind: direction,
          username: outcome.target.name,
          robloxUserId: outcome.target.id,
          from: rankLabel(outcome.from),
          to: rankLabel(outcome.to),
          moderatorDiscordId: interaction.user.id,
        });

        const lines = [`**${outcome.target.name}** was ${promoting ? 'promoted' : 'demoted'}: ${rankLabel(outcome.from)} → ${rankLabel(outcome.to)}.`];

        if (roles && (roles.added.length > 0 || roles.removed.length > 0)) lines.push('Their Discord roles were updated.');

        return await interaction.editReply({ content: lines.join('\n') });
      } catch (caught) {
        if (caught instanceof moderation.ModerationError) return reply(interaction, caught.message);
        throw caught;
      }
    },
  };
}

module.exports = { buildRankChangeCommand };
