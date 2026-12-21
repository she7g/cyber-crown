const { resolveRobloxTarget } = require('./rankChanges');
const accountLinks = require('../database/repositories/accountLinks');
const medalsRepo = require('../database/repositories/medals');

const MAX_MEDALS_PER_CLAN = 25;
const MAX_ROLES_PER_MEDAL = 10;
const MAX_NAME_LENGTH = 32;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_EMOJI_LENGTH = 64;
const MAX_REASON_LENGTH = 300;
const DEFAULT_EMOJI = '🏅';
const ID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLE_ID_FORMAT = /^\d{15,25}$/;

// The message of a MedalError is safe to show to users.
class MedalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MedalError';
  }
}

// Medal options arrive from autocomplete as IDs. Typing free text instead of picking one gives something else.
function assertMedalId(medalId) {
  if (!ID_FORMAT.test(medalId ?? '')) throw new MedalError('Pick a medal from the list that appears while you type.');
}

function normalizeName(name) {
  const trimmed = name.trim();

  if (!trimmed) throw new MedalError('The medal name cannot be empty.');
  if (trimmed.length > MAX_NAME_LENGTH) throw new MedalError(`The medal name can have at most ${MAX_NAME_LENGTH} characters.`);

  return trimmed;
}

// "off" (or an empty value) removes the text, which is stored as null.
function normalizeOptionalText(value, max, what) {
  const trimmed = value.trim();

  if (trimmed === '' || trimmed.toLowerCase() === 'off') return null;
  if (trimmed.length > max) throw new MedalError(`The ${what} can have at most ${max} characters.`);

  return trimmed;
}

// Roles come from the role options of the commands, so they are real role IDs. They are checked anyway, and repeated
// ones count once.
function normalizeRoleIds(roleIds) {
  const unique = [...new Set(roleIds ?? [])];

  if (!unique.every((id) => ROLE_ID_FORMAT.test(id))) throw new MedalError('One of the roles is not valid.');

  return unique;
}

// The emoji and the name, like "🏅 Veteran". Medals without an emoji get a default one.
function medalLabel(medal) {
  return `${medal.emoji ?? DEFAULT_EMOJI} ${medal.name}`;
}

function rethrow(error) {
  if (error instanceof medalsRepo.DuplicateMedalError) throw new MedalError(error.message);
  throw error;
}

function listMedals(clan) {
  return medalsRepo.listMedals(clan.id);
}

// roleIds are the Discord roles given to whoever receives the medal (at most 10).
async function createMedal(clan, createdBy, { name, description, emoji, roleIds }) {
  const existing = await medalsRepo.listMedals(clan.id);

  if (existing.length >= MAX_MEDALS_PER_CLAN) throw new MedalError(`A clan can have at most ${MAX_MEDALS_PER_CLAN} medals.`);

  const roles = normalizeRoleIds(roleIds);

  if (roles.length > MAX_ROLES_PER_MEDAL) throw new MedalError(`A medal can give at most ${MAX_ROLES_PER_MEDAL} roles.`);

  try {
    return await medalsRepo.createMedal(clan.id, {
      name: normalizeName(name),
      description: description == null ? null : normalizeOptionalText(description, MAX_DESCRIPTION_LENGTH, 'description'),
      emoji: emoji == null ? null : normalizeOptionalText(emoji, MAX_EMOJI_LENGTH, 'emoji'),
      createdBy,
      roleIds: roles,
    });
  } catch (error) {
    return rethrow(error);
  }
}

// Options that were not given (null or undefined) keep their current value. "off" removes the description or emoji.
// addRoleIds are added to the roles the medal gives, and removeRoleIds are taken out of them.
async function editMedal(clan, medalId, { name, description, emoji, addRoleIds, removeRoleIds }) {
  const current = await findMedal(clan, medalId);

  const adding = normalizeRoleIds(addRoleIds);
  const removing = normalizeRoleIds(removeRoleIds);

  if (adding.some((id) => removing.includes(id))) throw new MedalError('You cannot add and remove the same role at once.');

  const toAdd = adding.filter((id) => !current.roleIds.includes(id));
  const toRemove = removing.filter((id) => current.roleIds.includes(id));

  if (current.roleIds.length + toAdd.length - toRemove.length > MAX_ROLES_PER_MEDAL) {
    throw new MedalError(`A medal can give at most ${MAX_ROLES_PER_MEDAL} roles.`);
  }

  try {
    const medal = await medalsRepo.updateMedal(clan.id, medalId, {
      name: name == null ? undefined : normalizeName(name),
      description: description == null ? undefined : normalizeOptionalText(description, MAX_DESCRIPTION_LENGTH, 'description'),
      emoji: emoji == null ? undefined : normalizeOptionalText(emoji, MAX_EMOJI_LENGTH, 'emoji'),
      addRoleIds: toAdd,
      removeRoleIds: toRemove,
    });

    if (!medal) throw new MedalError('That medal no longer exists.');

    return medal;
  } catch (error) {
    return rethrow(error);
  }
}

// The medal with how many players hold it, for the confirmation before deleting it.
async function findMedal(clan, medalId) {
  assertMedalId(medalId);

  const medal = await medalsRepo.getMedal(clan.id, medalId);

  if (!medal) throw new MedalError('That medal no longer exists.');

  return medal;
}

async function deleteMedal(clan, medalId) {
  assertMedalId(medalId);

  if (!(await medalsRepo.deleteMedal(clan.id, medalId))) throw new MedalError('That medal no longer exists.');
}

// (Nobody awards a medal to themselves) not anymore. executor = { discordId }. The player is a username, a Discord user or a Roblox ID.
async function awardMedal({ clan, executor, medalId, username, discordUserId, robloxUserId, reason }) {
  const medal = await findMedal(clan, medalId);
  const target = await resolveRobloxTarget({ username, discordUserId, robloxUserId });
  //const myLink = await accountLinks.getLinkByDiscordId(executor.discordId);

  //if (myLink && String(myLink.robloxUserId) === String(target.id)) throw new MedalError('You cannot award a medal to yourself.');

  const cleanReason = reason == null ? null : reason.trim().slice(0, MAX_REASON_LENGTH) || null;

  const awarded = await medalsRepo.award({
    clanId: clan.id,
    medalId: medal.id,
    robloxUserId: target.id,
    robloxUsername: target.name,
    awardedBy: executor.discordId,
    reason: cleanReason,
  });

  if (!awarded) throw new MedalError(`${target.name} already has ${medalLabel(medal)}.`);

  return { medal, target, reason: cleanReason };
}

// The award is kept in the history, marked as taken back.
async function unawardMedal({ clan, executor, medalId, username, discordUserId, robloxUserId }) {
  const medal = await findMedal(clan, medalId);
  const target = await resolveRobloxTarget({ username, discordUserId, robloxUserId });

  const revoked = await medalsRepo.revoke({ clanId: clan.id, medalId: medal.id, robloxUserId: target.id, revokedBy: executor.discordId });

  if (!revoked) throw new MedalError(`${target.name} does not have ${medalLabel(medal)}.`);

  return { medal, target };
}

// The medals a player holds now.
async function playerMedals({ clan, username, discordUserId }) {
  const target = await resolveRobloxTarget({ username, discordUserId });

  return { target, awards: await medalsRepo.listForPlayer(clan.id, target.id) };
}

module.exports = {
  MAX_MEDALS_PER_CLAN,
  MAX_ROLES_PER_MEDAL,
  MedalError,
  medalLabel,
  listMedals,
  createMedal,
  editMedal,
  findMedal,
  deleteMedal,
  awardMedal,
  unawardMedal,
  playerMedals,
};
