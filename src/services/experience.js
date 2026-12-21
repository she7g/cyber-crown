const BAR_LENGTH = 10;

// ranks: the clan's ranks from the lowest to the highest (see /rank). robloxRankNumber: the player's rank in the
// Roblox group, or null when it is unknown. points: the approved points of the player.
// Returns { current, next, percent, remaining }. percent is null when there is nothing to measure.
function computeProgress({ ranks, robloxRankNumber, points }) {
  const currentIndex = robloxRankNumber === null ? -1 : ranks.findIndex((rank) => rank.robloxRank === robloxRankNumber);
  const current = currentIndex === -1 ? null : ranks[currentIndex];

  // The next rank is the one after the current. When the current rank is unknown, it is the first one whose XP is still ahead.
  const next = currentIndex === -1 ? (ranks.find((rank) => rank.xp > points) ?? null) : (ranks[currentIndex + 1] ?? null);

  if (next) {
    const remaining = Math.max(next.xp - points, 0);
    const percent = next.xp <= 0 ? 100 : Math.min(100, Math.max(0, Math.floor((points * 100) / next.xp)));

    return { current, next, percent, remaining };
  }

  return { current, next: null, percent: current ? 100 : null, remaining: 0 };
}

// Ten squares, one for each 10% (it never looks full before the XP is really reached).
function progressBar(percent) {
  const filled = Math.floor(percent / 10);

  return '🟦'.repeat(filled) + '⬜'.repeat(BAR_LENGTH - filled);
}

// "[T]: Trooper" when the rank has a prefix, otherwise just the name.
function rankLabel(rank) {
  return rank.prefix ? `${rank.prefix}: ${rank.name}` : rank.name;
}

// The text of the /xp card. fallbackRankName is the Roblox rank name, used when the clan has no matching rank.
function buildDescription({ pointsLabel, points, pending, progress, fallbackRankName }) {
  const lines = [];

  if (progress && progress.percent !== null) lines.push(`${progressBar(progress.percent)}  **${progress.percent}%**`, '');

  const rankName = progress?.current ? rankLabel(progress.current) : fallbackRankName;

  if (rankName) lines.push(`Rank: **${rankName}**`);

  lines.push(`${pointsLabel}: **${points}**`, `Pending: **${pending}**`);

  if (progress?.next) {
    lines.push('', `**${progress.remaining}** ${pointsLabel} remaining for **${rankLabel(progress.next)}** (**${progress.next.xp}** ${pointsLabel})`);
  } else if (progress?.current) {
    lines.push('', 'Highest rank reached.');
  }

  return lines.join('\n');
}

module.exports = { computeProgress, progressBar, rankLabel, buildDescription };
