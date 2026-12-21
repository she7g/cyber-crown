const config = require('./config');
const pool = require('./database/pool');
const client = require('./bot/client');
const { registerCommands } = require('./bot/loadCommands');
const { registerEvents } = require('./bot/loadEvents');
const { registerButtons } = require('./bot/loadButtons');
const { registerModLogChannel } = require('./bot/modLogChannel');
const { startEventScheduler } = require('./bot/eventScheduler');
const { createServer } = require('./web/server');

async function main() {
  // Fail fast if the database is unreachable.
  await pool.query('SELECT 1');
  console.log('[database] Connected.');

  registerCommands(client);
  registerEvents(client);
  registerButtons(client);
  registerModLogChannel(client);

  // The web server and the bot share one process, so API routes can use the Discord client directly.
  const app = createServer({ client });
  app.listen(config.web.port, () => {
    console.log(`[web] Listening on port ${config.web.port}`);
  });

  await client.login(config.discord.token);

  startEventScheduler(client);
}

main().catch((error) => {
  console.error('[startup] Fatal error:', error);
  process.exit(1);
});
