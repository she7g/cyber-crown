const pool = require('../pool');

const UNIQUE_VIOLATION = '23505';

class DuplicateNetworkNameError extends Error {
  constructor() {
    super('A network with that name already exists.');
    this.name = 'DuplicateNetworkNameError';
  }
}

function toNetwork(row) {
  return {
    id: row.id,
    name: row.name,
    ownerClanId: row.owner_clan_id,
    appealGuildId: row.appeal_guild_id,
    createdAt: row.created_at,
  };
}

// Creates the network and makes the clan its first member, taking part in nothing yet.
async function createNetwork({ name, ownerClanId }) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query('INSERT INTO networks (name, owner_clan_id) VALUES ($1, $2) RETURNING *', [name, ownerClanId]);

    await client.query('INSERT INTO network_members (network_id, clan_id) VALUES ($1, $2)', [rows[0].id, ownerClanId]);
    await client.query('COMMIT');

    return toNetwork(rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');

    if (error.code === UNIQUE_VIOLATION) throw new DuplicateNetworkNameError();

    throw error;
  } finally {
    client.release();
  }
}

// The networks a clan belongs to, each with the features the clan takes part in.
async function listForClan(clanId) {
  const { rows } = await pool.query(
    `SELECT n.*, m.features
     FROM network_members m
     JOIN networks n ON n.id = m.network_id
     WHERE m.clan_id = $1
     ORDER BY n.name`,
    [clanId],
  );

  return rows.map((row) => ({ ...toNetwork(row), features: row.features }));
}

// The network if the clan is a member, otherwise null.
async function getMembership(networkId, clanId) {
  const { rows } = await pool.query(
    `SELECT n.*, m.features
     FROM network_members m
     JOIN networks n ON n.id = m.network_id
     WHERE n.id = $1 AND m.clan_id = $2`,
    [networkId, clanId],
  );

  return rows[0] ? { ...toNetwork(rows[0]), features: rows[0].features } : null;
}

async function listMembers(networkId) {
  const { rows } = await pool.query(
    `SELECT c.id AS clan_id, c.name, c.roblox_group_id, c.discord_guild_id, m.features, m.joined_at
     FROM network_members m
     JOIN clans c ON c.id = m.clan_id
     WHERE m.network_id = $1
     ORDER BY m.joined_at`,
    [networkId],
  );

  return rows.map((row) => ({
    clanId: row.clan_id,
    name: row.name,
    robloxGroupId: row.roblox_group_id,
    guildId: row.discord_guild_id,
    features: row.features,
    joinedAt: row.joined_at,
  }));
}

// Returns true when the invitation was created, false when the clan was already invited.
async function addInvite(networkId, clanId, invitedBy) {
  const result = await pool.query(
    'INSERT INTO network_invites (network_id, clan_id, invited_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
    [networkId, clanId, invitedBy],
  );

  return result.rowCount > 0;
}

async function listInvitesForClan(clanId) {
  const { rows } = await pool.query(
    `SELECT i.network_id, n.name, i.invited_by, i.created_at
     FROM network_invites i
     JOIN networks n ON n.id = i.network_id
     WHERE i.clan_id = $1
     ORDER BY i.created_at`,
    [clanId],
  );

  return rows.map((row) => ({ networkId: row.network_id, networkName: row.name, invitedBy: row.invited_by, createdAt: row.created_at }));
}

// Turns an invitation into a membership. Returns false when there was no invitation.
async function acceptInvite(networkId, clanId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const deleted = await client.query('DELETE FROM network_invites WHERE network_id = $1 AND clan_id = $2', [networkId, clanId]);

    if (deleted.rowCount === 0) {
      await client.query('ROLLBACK');
      return false;
    }

    await client.query('INSERT INTO network_members (network_id, clan_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [networkId, clanId]);
    await client.query('COMMIT');

    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Returns true when the clan was a member.
async function removeMember(networkId, clanId) {
  const result = await pool.query('DELETE FROM network_members WHERE network_id = $1 AND clan_id = $2', [networkId, clanId]);
  return result.rowCount > 0;
}

async function setFeatures(networkId, clanId, features) {
  const result = await pool.query(
    'UPDATE network_members SET features = $3::text[] WHERE network_id = $1 AND clan_id = $2',
    [networkId, clanId, features],
  );

  return result.rowCount > 0;
}

// A null guild ID means the network has no appeal server.
async function setAppealGuild(networkId, guildId) {
  await pool.query('UPDATE networks SET appeal_guild_id = $2 WHERE id = $1', [networkId, guildId]);
}

async function deleteNetwork(networkId) {
  await pool.query('DELETE FROM networks WHERE id = $1', [networkId]);
}

// The clans whose data a clan can see for one feature: the clan itself, plus every clan that shares a network
// with it where both took part in that feature.
async function linkedClanIds(clanId, feature) {
  const { rows } = await pool.query(
    `SELECT $1::uuid AS clan_id
     UNION
     SELECT other.clan_id
     FROM network_members me
     JOIN network_members other ON other.network_id = me.network_id
     WHERE me.clan_id = $1::uuid AND $2::text = ANY(me.features) AND $2::text = ANY(other.features)`,
    [clanId, feature],
  );

  return rows.map((row) => row.clan_id);
}

// The clans a global ban started by this clan reaches (this clan included, when it takes part), each with its
// Discord server and the appeal servers of the networks they share. Empty when the clan takes part in no global ban.
async function globalBanParticipants(clanId) {
  const { rows } = await pool.query(
    `SELECT c.id AS clan_id, c.name, c.discord_guild_id,
            COALESCE(array_agg(DISTINCT n.appeal_guild_id) FILTER (WHERE n.appeal_guild_id IS NOT NULL), '{}') AS appeal_guild_ids
     FROM network_members me
     JOIN network_members other ON other.network_id = me.network_id
     JOIN networks n ON n.id = me.network_id
     JOIN clans c ON c.id = other.clan_id
     WHERE me.clan_id = $1::uuid AND 'globalban' = ANY(me.features) AND 'globalban' = ANY(other.features)
     GROUP BY c.id, c.name, c.discord_guild_id
     ORDER BY c.name`,
    [clanId],
  );

  return rows.map((row) => ({
    clanId: row.clan_id,
    name: row.name,
    guildId: row.discord_guild_id,
    appealGuildIds: row.appeal_guild_ids,
  }));
}

module.exports = {
  DuplicateNetworkNameError,
  createNetwork,
  listForClan,
  getMembership,
  listMembers,
  addInvite,
  listInvitesForClan,
  acceptInvite,
  removeMember,
  setFeatures,
  setAppealGuild,
  deleteNetwork,
  linkedClanIds,
  globalBanParticipants,
};
