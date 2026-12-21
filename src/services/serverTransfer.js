const crypto = require('node:crypto');
const config = require('../config');
const clansRepo = require('../database/repositories/clans');
const transfersRepo = require('../database/repositories/serverTransfers');

const CODE_TTL_MINUTES = 15;
const CODE_LENGTH = 10;
// 32 characters, without the ones that look alike (0, O, 1, I), so every random byte maps evenly onto one.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// The message of a TransferError is safe to show to users.
class TransferError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TransferError';
  }
}

function generateCode() {
  return [...crypto.randomBytes(CODE_LENGTH)].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

// People may type the code in lower case, with spaces or with the dash.
function normalizeCode(code) {
  return String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashCode(code) {
  return crypto.createHash('sha256').update(normalizeCode(code)).digest('hex');
}

// "ABCDE-FGHJK", easier to read and to copy.
function formatCode(code) {
  return `${code.slice(0, CODE_LENGTH / 2)}-${code.slice(CODE_LENGTH / 2)}`;
}

// Step 1, in the current server: creates a code that lets the clan owner move the clan to another server.
// A new code replaces the previous one. The code is only stored hashed.
async function startTransfer({ clan, actorId, now = new Date() }) {
  const code = generateCode();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000);

  await transfersRepo.save({ clanId: clan.id, codeHash: hashCode(code), expiresAt, createdBy: actorId });

  return { code: formatCode(code), expiresAt };
}

// Step 2, in the new server: moves the clan here. Only the owner of the clan can, and the new server cannot have a clan.
async function claimTransfer({ code, guildId, actorId, now = new Date() }) {
  const transfer = await transfersRepo.findByHash(hashCode(code));

  if (!transfer || transfer.expiresAt.getTime() <= now.getTime()) {
    throw new TransferError('That code is not valid or has expired. Run `/transferserver start` again in the old server.');
  }

  const clan = await clansRepo.findById(transfer.clanId);

  if (!clan) throw new TransferError('That clan does not exist anymore.');

  // Clans created before owners existed belong to the bot owner.
  if (actorId !== (clan.ownerId ?? config.discord.ownerId)) throw new TransferError('Only the clan owner can move the clan.');
  if (clan.discordGuildId === guildId) throw new TransferError('The clan is already in this server.');
  if ((await clansRepo.findByGuild(guildId)).length > 0) throw new TransferError('This server already has a clan. Each server can have only one.');

  try {
    const moved = await clansRepo.moveToGuild(clan.id, guildId);

    return { clan: moved, fromGuildId: clan.discordGuildId };
  } catch (error) {
    if (error instanceof clansRepo.GuildHasClanError) throw new TransferError('This server already has a clan. Each server can have only one.');
    throw error;
  }
}

module.exports = { CODE_TTL_MINUTES, TransferError, startTransfer, claimTransfer };
