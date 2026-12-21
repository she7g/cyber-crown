const moderation = require('./moderation');
const discordModeration = require('./discordModeration');
const moderationLog = require('./moderationLog');
const { formatDuration } = require('./duration');
const secrets = require('./secrets');
const openCloud = require('./openCloud');
const accountLinks = require('../database/repositories/accountLinks');
const clansRepo = require('../database/repositories/clans');
const networksRepo = require('../database/repositories/networks');
const universesRepo = require('../database/repositories/universes');
const punishmentsRepo = require('../database/repositories/punishments');

// Works out who the action is about: a Roblox account, a Discord account, or both (found through the link).
async function resolveTargets({ username, discordUserId }) {
  let robloxTarget = null;
  let discordId = discordUserId ?? null;

  if (username) {
    robloxTarget = await moderation.lookupTarget(username);

    if (!discordId) {
      const link = await accountLinks.getLinkByRobloxUserId(robloxTarget.id);
      discordId = link ? link.discordId : null;
    }
  } else if (discordId) {
    const link = await accountLinks.getLinkByDiscordId(discordId);
    if (link) robloxTarget = { id: link.robloxUserId, name: link.robloxUsername };
  }

  return { robloxTarget, discordId };
}

// The clan's Roblox key, or the reason why it cannot be used.
async function loadKey(clanId) {
  const encrypted = await clansRepo.getRobloxKey(clanId);

  if (!encrypted) return { error: 'no Roblox key' };

  try {
    return { apiKey: secrets.decrypt(encrypted) };
  } catch (error) {
    if (error instanceof secrets.SecretsError) return { error: 'its Roblox key cannot be read' };
    throw error;
  }
}

// Applies (active = true) or lifts (active = false) the restriction in every game of the clan, with the clan's own key.
async function restrictGames({ clanId, userId, active, durationSeconds, privateReason, displayReason, excludeAltAccounts }) {
  const games = await universesRepo.listUniverses(clanId);

  if (games.length === 0) return { ok: 0, failed: 0, note: 'no game linked' };

  const key = await loadKey(clanId);

  if (key.error) return { ok: 0, failed: games.length, note: key.error };

  const result = { ok: 0, failed: 0, note: null };

  for (const game of games) {
    try {
      await openCloud.setGameJoinRestriction({
        apiKey: key.apiKey,
        universeId: game.universeId,
        userId,
        active,
        durationSeconds,
        privateReason,
        displayReason,
        excludeAltAccounts,
      });
      result.ok += 1;
    } catch (error) {
      if (!(error instanceof openCloud.OpenCloudError)) throw error;
      result.failed += 1;
      result.note = error.message;
    }
  }

  return result;
}

// Bans or unbans the Discord account in the clan's server. Discord bans are permanent, so a temporary global ban
// leaves Discord alone. The appeal server of the network is never touched.
async function restrictDiscord({ participant, discordId, active, durationSeconds, getGuild, reason }) {
  if (!discordId) return { status: 'no-account' };
  if (!participant.guildId) return { status: 'no-server' };
  if (participant.appealGuildIds.includes(participant.guildId)) return { status: 'appeal' };
  if (active && durationSeconds !== null) return { status: 'temporary' };

  const guild = await getGuild(participant.guildId);

  if (!guild) return { status: 'bot-missing' };

  try {
    if (active) {
      const member = await discordModeration.fetchMember(guild, discordId);

      if (member && !member.bannable) return { status: 'failed', note: 'their role is above mine' };

      await guild.members.ban(discordId, { reason });
      return { status: 'banned' };
    }

    await guild.members.unban(discordId, reason);
    return { status: 'unbanned' };
  } catch (error) {
    if (error?.code === 10026) return { status: 'not-banned' };
    if (error?.code === 50013) return { status: 'failed', note: 'I lack the Ban Members permission there' };

    console.error(`[globalban] Discord action failed in guild ${participant.guildId}:`, error?.message);
    return { status: 'failed', note: 'Discord refused' };
  }
}

// The same flow for a global ban (active = true) and a global unban (active = false).
// executor = { discordId, isOwner }. getGuild(guildId) returns a Discord guild, or null when the bot is not in it.
async function apply({
  active, clan, executor, executorMember, executingGuild, getGuild,
  username, discordUserId, durationSeconds = null, privateReason, displayReason, excludeAltAccounts,
}) {
  const { robloxTarget, discordId } = await resolveTargets({ username, discordUserId });

  if (!robloxTarget && !discordId) throw new moderation.ModerationError('Give a Roblox username or pick a Discord user.');
  if (discordId && discordId === executor.discordId) throw new moderation.ModerationError('You cannot moderate yourself.');

  if (robloxTarget) await moderation.assertCanModerate({ clan, executor, targetRobloxId: robloxTarget.id });

  // Moderators cannot reach people whose highest role in their own server is not below theirs.
  if (discordId && executingGuild && executorMember) {
    const member = await discordModeration.fetchMember(executingGuild, discordId);

    try {
      discordModeration.assertCanActOn({ guild: executingGuild, executorMember, executorIsOwner: executor.isOwner, user: { id: discordId }, member });
    } catch (error) {
      if (error instanceof discordModeration.DiscordModerationError) throw new moderation.ModerationError(error.message);
      throw error;
    }
  }

  const participants = await networksRepo.globalBanParticipants(clan.id);

  if (participants.length === 0) {
    throw new moderation.ModerationError('Your clan does not take part in the global ban of any network. Turn it on with `/network features`.');
  }

  const reason = `${active ? 'Global ban' : 'Global unban'} from ${clan.name}: ${privateReason ?? 'no reason given'}`.slice(0, 512);
  const results = [];

  for (const participant of participants) {
    const games = robloxTarget
      ? await restrictGames({ clanId: participant.clanId, userId: robloxTarget.id, active, durationSeconds, privateReason, displayReason, excludeAltAccounts })
      : null;
    const discord = await restrictDiscord({ participant, discordId, active, durationSeconds, getGuild, reason });

    // The clan's history only gets an entry when something really happened there.
    if ((games && games.ok > 0) || ['banned', 'unbanned'].includes(discord.status)) {
      await punishmentsRepo.record({
        clanId: participant.clanId,
        sourceClanId: clan.id,
        type: active ? 'globalban' : 'globalunban',
        moderatorDiscordId: executor.discordId,
        targetRobloxId: robloxTarget ? robloxTarget.id : null,
        targetUsername: robloxTarget ? robloxTarget.name : null,
        targetDiscordId: discordId,
        durationSeconds: active ? durationSeconds : null,
        privateReason: privateReason ?? null,
        displayReason: displayReason ?? null,
        excludeAltAccounts: active ? Boolean(excludeAltAccounts) : null,
      });
    }

    results.push({ clanName: participant.name, games, discord });
  }

  await moderationLog.record({
    clan,
    actorId: executor.discordId,
    action: active ? 'globalban' : 'globalunban',
    target: [robloxTarget ? `${robloxTarget.name} (${robloxTarget.id})` : null, discordId ? `<@${discordId}>` : null].filter(Boolean).join(' • '),
    details: `${results.length} clan(s) • ${active ? `${formatDuration(durationSeconds)} • ` : ''}${privateReason ?? 'no reason given'}`,
  });

  return { robloxTarget, discordId, results };
}

const globalBan = (options) => apply({ ...options, active: true });
const globalUnban = (options) => apply({ ...options, active: false });

const DISCORD_TEXT = {
  banned: 'banned',
  unbanned: 'unbanned',
  appeal: 'skipped (appeal server)',
  temporary: 'skipped (temporary ban)',
  'no-account': 'no linked account',
  'no-server': 'no server',
  'bot-missing': 'I am not in that server',
  'not-banned': 'was not banned',
};

// One line about what happened in one clan.
function describeClanResult({ games, discord }) {
  const parts = [];

  if (games) {
    const total = games.ok + games.failed;

    if (total === 0) parts.push(`Games: ${games.note}`);
    else parts.push(`Games: ${games.ok}/${total} done${games.failed > 0 && games.note ? ` (${games.note})` : ''}`);
  }

  parts.push(`Discord: ${discord.status === 'failed' ? `failed (${discord.note})` : DISCORD_TEXT[discord.status]}`);

  const worked = (games && games.ok > 0) || ['banned', 'unbanned'].includes(discord.status);
  const problem = (games && games.failed > 0) || discord.status === 'failed';

  return `${problem ? '⚠️' : worked ? '✅' : '➖'} ${parts.join(' • ')}`;
}

module.exports = { globalBan, globalUnban, describeClanResult };
