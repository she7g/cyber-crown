const fs = require('node:fs');
const path = require('node:path');

const EVENTS_DIR = path.join(__dirname, 'events');

function registerEvents(client) {
  const files = fs.readdirSync(EVENTS_DIR).filter((file) => file.endsWith('.js'));

  for (const file of files) {
    const event = require(path.join(EVENTS_DIR, file));

    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args));
    } else {
      client.on(event.name, (...args) => event.execute(...args));
    }
  }

  console.log(`[events] Loaded ${files.length} event(s).`);
}

module.exports = { registerEvents };
