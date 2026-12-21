require('dotenv').config();

const required = ['DISCORD_TOKEN', 'DISCORD_CLIENT_ID', 'DATABASE_URL'];
const missing = required.filter((key) => !process.env[key]);

if (missing.length > 0) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}

module.exports = {
  discord: {
    token: process.env.DISCORD_TOKEN,
    clientId: process.env.DISCORD_CLIENT_ID,
    // Optional. When set, slash commands are registered only in this guild.
    guildId: process.env.DISCORD_GUILD_ID || null,
    // The only person who can create clans and transfer their ownership.
    ownerId: process.env.BOT_OWNER_ID || '726142968490229770',
  },
  database: {
    url: process.env.DATABASE_URL,
  },
  web: {
    port: Number(process.env.PORT) || 3000,
  },
  security: {
    // 64 hex characters (32 bytes). Encrypts the Roblox API keys stored in the database.
    encryptionKey: process.env.ENCRYPTION_KEY || null,
  },
};
