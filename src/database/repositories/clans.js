const pool = require('../pool');
const { generateApiKey } = require('../../services/apiKeys');

const MAX_KEY_ATTEMPTS = 5;
const UNIQUE_VIOLATION = '23505';

class DuplicateGroupError extends Error {
  constructor() {
    super('A clan for this Roblox group already exists.');
    this.name = 'DuplicateGroupError';
  }
}

class GuildHasClanError extends Error {
  constructor() {
    super('This server already has a clan.');
    this.name = 'GuildHasClanError';
  }
}

// Maps a database row to the shape used by the rest of the app. It never exposes the key hash.
// Note: node-postgres returns BIGINT columns as strings.
function toClan(row) {
  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    robloxGroupId: row.roblox_group_id,
    robloxUniverseId: row.roblox_universe_id,
    pointsLabel: row.points_label,
    discordGuildId: row.discord_guild_id,
    reviewChannelId: row.review_channel_id,
    announceChannelId: row.announce_channel_id,
    reviewerRoleId: row.reviewer_role_id,
    nicknameTemplate: row.nickname_template,
    ownerId: row.owner_discord_id,
    logChannelId: row.log_channel_id,
    antinukeEnabled: row.antinuke_enabled,
    antinukeLimit: row.antinuke_limit,
    antinukeWindowMinutes: row.antinuke_window_minutes,
    apiScopes: row.api_scopes,
    eventsRoleId: row.events_role_id,
    pointsEmoji: row.points_emoji,
    reasonRequired: row.reason_required,
    minAccountAgeDays: row.min_account_age_days,
    smartlogEnabled: row.smartlog_enabled,
    createdAt: row.created_at,
  };
}

function isPrefixCollision(error) {
  return error.code === UNIQUE_VIOLATION && error.constraint === 'clans_api_key_prefix_key';
}

// Creates a clan without an API key: the clan owner creates the first key with rotateApiKey,
// so the key is only ever shown to them. A server can have only one clan.
async function createClan({ name, robloxGroupId, robloxUniverseId = null, discordGuildId = null, ownerDiscordId = null }) {
  if (discordGuildId && (await findByGuild(discordGuildId)).length > 0) throw new GuildHasClanError();

  try {
    const { rows } = await pool.query(
      `INSERT INTO clans (name, roblox_group_id, roblox_universe_id, discord_guild_id, owner_discord_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [name, robloxGroupId, robloxUniverseId, discordGuildId, ownerDiscordId],
    );

    return toClan(rows[0]);
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION && error.constraint === 'clans_roblox_group_id_key') {
      throw new DuplicateGroupError();
    }
    if (error.code === UNIQUE_VIOLATION && error.constraint === 'clans_discord_guild_id_key') {
      throw new GuildHasClanError();
    }
    throw error;
  }
}

// Replaces the clan's API key (or creates the first one). The old key stops working immediately.
async function rotateApiKey(clanId) {
  for (let attempt = 0; attempt < MAX_KEY_ATTEMPTS; attempt += 1) {
    const { key, prefix, hash } = generateApiKey();

    try {
      const { rows } = await pool.query(
        'UPDATE clans SET api_key_prefix = $2, api_key_hash = $3 WHERE id = $1 RETURNING *',
        [clanId, prefix, hash],
      );

      return rows.length > 0 ? { clan: toClan(rows[0]), apiKey: key } : null;
    } catch (error) {
      if (!isPrefixCollision(error)) throw error;
    }
  }

  throw new Error('Could not generate a unique API key.');
}

// Used by the authentication middleware: returns the clan plus its stored key hash.
async function findForAuth(prefix) {
  const { rows } = await pool.query('SELECT * FROM clans WHERE api_key_prefix = $1', [prefix]);

  if (rows.length === 0) return null;

  return { clan: toClan(rows[0]), apiKeyHash: rows[0].api_key_hash };
}

async function findById(clanId) {
  const { rows } = await pool.query('SELECT * FROM clans WHERE id = $1', [clanId]);
  return toClan(rows[0]);
}

async function findByGuild(discordGuildId) {
  const { rows } = await pool.query(
    'SELECT * FROM clans WHERE discord_guild_id = $1 ORDER BY created_at',
    [discordGuildId],
  );

  return rows.map(toClan);
}

// Updates only the settings that were provided. Missing values keep their current value.
async function updateSettings(clanId, { pointsLabel, reviewChannelId, announceChannelId, reviewerRoleId, logChannelId, eventsRoleId }) {
  const { rows } = await pool.query(
    `UPDATE clans SET
       points_label = COALESCE($2, points_label),
       review_channel_id = COALESCE($3, review_channel_id),
       announce_channel_id = COALESCE($4, announce_channel_id),
       reviewer_role_id = COALESCE($5, reviewer_role_id),
       log_channel_id = COALESCE($6, log_channel_id),
       events_role_id = COALESCE($7, events_role_id)
     WHERE id = $1
     RETURNING *`,
    [clanId, pointsLabel ?? null, reviewChannelId ?? null, announceChannelId ?? null, reviewerRoleId ?? null, logChannelId ?? null, eventsRoleId ?? null],
  );

  return toClan(rows[0]);
}

// A null template disables the automatic nickname.
async function setNicknameTemplate(clanId, template) {
  const { rows } = await pool.query(
    'UPDATE clans SET nickname_template = $2 WHERE id = $1 RETURNING *',
    [clanId, template],
  );

  return toClan(rows[0]);
}

async function setOwner(clanId, ownerDiscordId) {
  const { rows } = await pool.query(
    'UPDATE clans SET owner_discord_id = $2 WHERE id = $1 RETURNING *',
    [clanId, ownerDiscordId],
  );

  return toClan(rows[0]);
}

// The Roblox API key is stored encrypted (see services/secrets.js). Only the moderation service decrypts it.
async function getRobloxKey(clanId) {
  const { rows } = await pool.query('SELECT roblox_api_key_encrypted FROM clans WHERE id = $1', [clanId]);
  return rows[0]?.roblox_api_key_encrypted ?? null;
}

// A null value removes the key.
async function setRobloxKey(clanId, encryptedKey) {
  await pool.query('UPDATE clans SET roblox_api_key_encrypted = $2 WHERE id = $1', [clanId, encryptedKey]);
}

async function findByRobloxGroupId(robloxGroupId) {
  const { rows } = await pool.query('SELECT * FROM clans WHERE roblox_group_id = $1', [robloxGroupId]);
  return toClan(rows[0]);
}

// Only the settings that were provided change.
async function setAntinuke(clanId, { enabled, limit, windowMinutes }) {
  const { rows } = await pool.query(
    `UPDATE clans SET
       antinuke_enabled = COALESCE($2::boolean, antinuke_enabled),
       antinuke_limit = COALESCE($3::int, antinuke_limit),
       antinuke_window_minutes = COALESCE($4::int, antinuke_window_minutes)
     WHERE id = $1
     RETURNING *`,
    [clanId, enabled ?? null, limit ?? null, windowMinutes ?? null],
  );

  return toClan(rows[0]);
}

// Replaces the access grants of the clan's API key.
async function setApiScopes(clanId, scopes) {
  const { rows } = await pool.query('UPDATE clans SET api_scopes = $2::text[] WHERE id = $1 RETURNING *', [clanId, scopes]);

  return toClan(rows[0]);
}

// Moves the clan to another Discord server. Channels and roles of the old server do not exist in the new one, so
// everything that points at them is cleared: the clan's channels and reviewer role, the Discord roles of its ranks, the
// roles of its medals, and the role grants of permissions and event hosts. Grants to people stay. Returns null when the
// clan does not exist.
async function moveToGuild(clanId, newGuildId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const previous = await client.query('SELECT discord_guild_id FROM clans WHERE id = $1 FOR UPDATE', [clanId]);

    if (previous.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    const oldGuildId = previous.rows[0].discord_guild_id;

    const { rows } = await client.query(
      `UPDATE clans SET
         discord_guild_id = $2,
         review_channel_id = NULL,
         announce_channel_id = NULL,
         log_channel_id = NULL,
         reviewer_role_id = NULL,
         events_role_id = NULL
       WHERE id = $1
       RETURNING *`,
      [clanId, newGuildId],
    );

    await client.query('DELETE FROM rank_roles WHERE rank_id IN (SELECT id FROM clan_ranks WHERE clan_id = $1)', [clanId]);
    await client.query(`DELETE FROM permission_grants WHERE clan_id = $1 AND subject_type = 'role'`, [clanId]);
    await client.query(
      `DELETE FROM event_type_hosts
       WHERE subject_type = 'role' AND event_type_id IN (SELECT id FROM event_types WHERE clan_id = $1)`,
      [clanId],
    );
    await client.query('DELETE FROM medal_roles WHERE medal_id IN (SELECT id FROM medals WHERE clan_id = $1)', [clanId]);
    await client.query('UPDATE events SET channel_id = NULL, message_id = NULL WHERE clan_id = $1', [clanId]);

    // The appeal server of a network follows the clan that was using it.
    if (oldGuildId) await client.query('UPDATE networks SET appeal_guild_id = $2 WHERE appeal_guild_id = $1', [oldGuildId, newGuildId]);

    await client.query('DELETE FROM clan_server_transfers WHERE clan_id = $1', [clanId]);
    await client.query('COMMIT');

    return toClan(rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');

    if (error.code === UNIQUE_VIOLATION && error.constraint === 'clans_discord_guild_id_key') throw new GuildHasClanError();

    throw error;
  } finally {
    client.release();
  }
}

// The columns /clan info and /smartlog config can change. The column name goes into the SQL, so only these are accepted.
const PANEL_COLUMNS = new Set([
  'points_label',
  'points_emoji',
  'reason_required',
  'log_channel_id',
  'announce_channel_id',
  'events_role_id',
  'min_account_age_days',
  'review_channel_id',
  'smartlog_enabled',
]);

// Saves one setting. A null value clears it.
async function setSetting(clanId, column, value) {
  if (!PANEL_COLUMNS.has(column)) throw new Error(`Unknown clan setting: ${column}`);

  const { rows } = await pool.query(`UPDATE clans SET ${column} = $2 WHERE id = $1 RETURNING *`, [clanId, value]);

  return toClan(rows[0]);
}

module.exports = {
  DuplicateGroupError,
  GuildHasClanError,
  createClan,
  rotateApiKey,
  findForAuth,
  findById,
  findByGuild,
  updateSettings,
  setNicknameTemplate,
  setOwner,
  getRobloxKey,
  setRobloxKey,
  findByRobloxGroupId,
  setAntinuke,
  setApiScopes,
  moveToGuild,
  setSetting,
};
