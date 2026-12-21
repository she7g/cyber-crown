const clansRepo = require('../database/repositories/clans');
const networksRepo = require('../database/repositories/networks');

const MAX_NETWORKS_PER_CLAN = 5;
const MAX_MEMBERS_PER_NETWORK = 20;
const MAX_NAME_LENGTH = 32;
const ID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What a clan can take part in. A feature only works between clans of the same network that both turned it on.
// Descriptions must stay under 100 characters: they are shown in the select menu.
const NETWORK_FEATURES = [
  { key: 'blacklist', label: 'Blacklist', description: 'Blacklists of the members count for everyone taking part.' },
  { key: 'globalban', label: 'Global ban', description: 'Global bans reach the games and servers of everyone taking part.' },
  { key: 'history', label: 'Punishment history', description: 'Shows what the other members recorded in /punishments.' },
];

const FEATURE_KEYS = new Set(NETWORK_FEATURES.map((feature) => feature.key));

// The message of a NetworkError is safe to show to users.
class NetworkError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NetworkError';
  }
}

function assertId(id) {
  if (!ID_FORMAT.test(id ?? '')) throw new NetworkError('Pick a network from the list that appears while you type.');
}

function assertOwner(clan, network) {
  if (network.ownerClanId !== clan.id) throw new NetworkError('Only the clan that created the network can do this.');
}

async function createNetwork(clan, name) {
  const trimmed = name.trim();

  if (!trimmed) throw new NetworkError('The network name cannot be empty.');
  if (trimmed.length > MAX_NAME_LENGTH) throw new NetworkError(`The network name can have at most ${MAX_NAME_LENGTH} characters.`);

  const mine = await networksRepo.listForClan(clan.id);

  if (mine.length >= MAX_NETWORKS_PER_CLAN) throw new NetworkError(`A clan can be in at most ${MAX_NETWORKS_PER_CLAN} networks.`);

  try {
    return await networksRepo.createNetwork({ name: trimmed, ownerClanId: clan.id });
  } catch (error) {
    if (error instanceof networksRepo.DuplicateNetworkNameError) throw new NetworkError(error.message);
    throw error;
  }
}

// The network a command is about: the one picked, or the only one the clan is in.
async function resolveNetwork(clan, requestedId) {
  const mine = await networksRepo.listForClan(clan.id);

  if (mine.length === 0) {
    throw new NetworkError('Your clan is not in any network. Create one with `/network create`, or join one you were invited to.');
  }

  if (requestedId) {
    assertId(requestedId);

    const found = mine.find((network) => network.id === requestedId);

    if (!found) throw new NetworkError('Your clan is not in that network.');

    return found;
  }

  if (mine.length > 1) throw new NetworkError('Your clan is in more than one network. Pick one with the `network` option.');

  return mine[0];
}

// Invites the clan of a Roblox group. The invitation is accepted by that clan's owner with /network join.
async function invite(clan, network, robloxGroupId, invitedBy) {
  assertOwner(clan, network);

  const target = await clansRepo.findByRobloxGroupId(robloxGroupId);

  if (!target) throw new NetworkError('No clan is registered for that Roblox group.');

  const members = await networksRepo.listMembers(network.id);

  if (members.some((member) => member.clanId === target.id)) throw new NetworkError(`${target.name} is already in the network.`);
  if (members.length >= MAX_MEMBERS_PER_NETWORK) throw new NetworkError(`A network can have at most ${MAX_MEMBERS_PER_NETWORK} clans.`);

  if (!(await networksRepo.addInvite(network.id, target.id, invitedBy))) throw new NetworkError(`${target.name} was already invited.`);

  return target;
}

function listInvites(clan) {
  return networksRepo.listInvitesForClan(clan.id);
}

async function join(clan, networkId) {
  assertId(networkId);

  const mine = await networksRepo.listForClan(clan.id);

  if (mine.length >= MAX_NETWORKS_PER_CLAN) throw new NetworkError(`A clan can be in at most ${MAX_NETWORKS_PER_CLAN} networks.`);

  if (!(await networksRepo.acceptInvite(networkId, clan.id))) throw new NetworkError('Your clan has no invitation to that network.');

  return (await networksRepo.listForClan(clan.id)).find((network) => network.id === networkId);
}

// The appeal server stops being one when its clan leaves the network.
async function clearAppealIf(network, guildId) {
  if (guildId && network.appealGuildId === guildId) await networksRepo.setAppealGuild(network.id, null);
}

// The clan that created a network can only leave it as the last member, which closes the network.
async function leave(clan, network) {
  if (network.ownerClanId === clan.id) {
    const members = await networksRepo.listMembers(network.id);

    if (members.length > 1) {
      throw new NetworkError('You created this network, so you cannot leave while other clans are in it. Remove them with `/network kick` first.');
    }

    await networksRepo.deleteNetwork(network.id);

    return { disbanded: true };
  }

  await networksRepo.removeMember(network.id, clan.id);
  await clearAppealIf(network, clan.discordGuildId);

  return { disbanded: false };
}

async function kick(clan, network, robloxGroupId) {
  assertOwner(clan, network);

  const target = await clansRepo.findByRobloxGroupId(robloxGroupId);

  if (!target) throw new NetworkError('No clan is registered for that Roblox group.');
  if (target.id === clan.id) throw new NetworkError('You cannot remove your own clan. Use `/network leave`.');
  if (!(await networksRepo.removeMember(network.id, target.id))) throw new NetworkError(`${target.name} is not in the network.`);

  await clearAppealIf(network, target.discordGuildId);

  return target;
}

// Replaces the features the clan takes part in.
async function setFeatures(clan, networkId, features) {
  assertId(networkId);

  if (features.some((feature) => !FEATURE_KEYS.has(feature))) throw new NetworkError('One of those features does not exist.');

  const membership = await networksRepo.getMembership(networkId, clan.id);

  if (!membership) throw new NetworkError('Your clan is not in that network.');

  const unique = [...new Set(features)];

  await networksRepo.setFeatures(networkId, clan.id, unique);

  return { network: membership, features: unique };
}

// Picks which member's server is the appeal server (null removes it). Global bans never reach the appeal server.
async function setAppeal(clan, network, robloxGroupId) {
  assertOwner(clan, network);

  if (robloxGroupId === null) {
    await networksRepo.setAppealGuild(network.id, null);
    return null;
  }

  const target = await clansRepo.findByRobloxGroupId(robloxGroupId);
  const members = await networksRepo.listMembers(network.id);

  if (!target || !members.some((member) => member.clanId === target.id)) throw new NetworkError('That clan is not in the network.');
  if (!target.discordGuildId) throw new NetworkError('That clan has no Discord server.');

  await networksRepo.setAppealGuild(network.id, target.discordGuildId);

  return target;
}

async function info(network) {
  return { network, members: await networksRepo.listMembers(network.id) };
}

module.exports = {
  NETWORK_FEATURES,
  NetworkError,
  createNetwork,
  resolveNetwork,
  invite,
  listInvites,
  join,
  leave,
  kick,
  setFeatures,
  setAppeal,
  info,
};
