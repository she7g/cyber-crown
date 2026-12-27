const { AsyncLocalStorage } = require('node:async_hooks');
const config = require('./config');

const MAX_NOTES = 10;
const MAX_NOTE_LENGTH = 600;
const MAX_BLOCK_LENGTH = 1200;
const MAX_MESSAGE_LENGTH = 2000;

// Each interaction is handled inside its own context, so the notes of one command never leak into another.
const storage = new AsyncLocalStorage();

function runWithDebug(task) {
  return storage.run({ notes: [] }, task);
}

// Remembers a technical detail of something that failed, like the HTTP status and what Roblox answered. It also goes to
// the terminal. It never throws, and does nothing extra outside of a command.
function addDebugNote(note) {
  const text = String(note).slice(0, MAX_NOTE_LENGTH);

  console.warn(`[debug] ${text}`);

  const store = storage.getStore();

  if (store && store.notes.length < MAX_NOTES) store.notes.push(text);
}

// Who sees the debug block: the bot owner. DEBUG_ERRORS=all shows it to everyone, and DEBUG_ERRORS=off to nobody.
function canSeeDebug(userId) {
  const mode = (process.env.DEBUG_ERRORS ?? '').toLowerCase();

  if (mode === 'off') return false;

  return mode === 'all' || userId === config.discord.ownerId;
}

function formatBlock(notes) {
  const body = notes.join('\n').replaceAll('```', "'''").slice(0, MAX_BLOCK_LENGTH);

  return `🐞 **Debug**\n\`\`\`\n${body}\n\`\`\``;
}

// Adds the notes of what failed to the end of a message that is about to be sent, once, and only when there are notes.
// "options" is what reply, editReply and followUp take: a text or an object.
function withDebug(options) {
  const store = storage.getStore();

  if (!store || store.notes.length === 0) return options;

  // Messages made of components (like /clan info) cannot carry text.
  if (options?.flags & 32768) return options;

  const block = formatBlock(store.notes);

  store.notes.length = 0;

  const base = typeof options === 'string' ? options : (options?.content ?? '');
  const room = MAX_MESSAGE_LENGTH - base.length - 2;
  const content = base ? `${base}\n\n${room >= block.length ? block : `${block.slice(0, Math.max(room - 4, 0))}\n\`\`\``}` : block;

  // A message already at the limit has no room for notes.
  if (base && room < 40) return options;

  return typeof options === 'string' ? content : { ...options, content };
}

// Makes the replies of an interaction carry the notes, for the people allowed to see them.
function attachDebug(interaction) {
  if (!canSeeDebug(interaction.user.id)) return;

  for (const method of ['reply', 'editReply', 'followUp']) {
    const original = interaction[method]?.bind(interaction);

    if (original) interaction[method] = (options) => original(withDebug(options));
  }
}

module.exports = { runWithDebug, addDebugNote, canSeeDebug, withDebug, attachDebug };
