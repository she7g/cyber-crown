const crypto = require('node:crypto');
const config = require('../config');

// The message of a SecretsError is safe to show to users.
class SecretsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SecretsError';
  }
}

function loadKey() {
  const hex = config.security.encryptionKey;

  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) {
    throw new SecretsError('The bot has no valid ENCRYPTION_KEY (64 hex characters). The bot owner must set it in the .env file.');
  }

  return Buffer.from(hex, 'hex');
}

function isConfigured() {
  try {
    loadKey();
    return true;
  } catch {
    return false;
  }
}

// AES-256-GCM. The result is "iv.authTag.data", each part in base64.
function encrypt(plainText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', loadKey(), iv);
  const data = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);

  return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.');
}

function decrypt(payload) {
  const parts = payload.split('.');

  if (parts.length !== 3) throw new SecretsError('The stored Roblox key is corrupted. The owner must set it again with /roblox key.');

  const [iv, tag, data] = parts.map((part) => Buffer.from(part, 'base64'));
  const key = loadKey();

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new SecretsError('The stored Roblox key could not be decrypted. The encryption key may have changed, so the owner must set the Roblox key again with /roblox key.');
  }
}

module.exports = { SecretsError, isConfigured, encrypt, decrypt };
