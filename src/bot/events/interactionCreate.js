const { Events, MessageFlags } = require('discord.js');
const { addDebugNote, attachDebug, runWithDebug } = require('../../debug');

async function replyWithError(interaction, label, error) {
  console.error(`[bot] Error while handling ${label}:`, error);

  // The debug block (only the bot owner sees it) gets the start of the stack, so the cause is visible without the terminal.
  addDebugNote(`${label} failed: ${error?.stack ?? error}`);

  const payload = {
    content: 'Something went wrong while handling this interaction.',
    flags: MessageFlags.Ephemeral,
  };

  try {
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(payload);
    } else {
      await interaction.reply(payload);
    }
  } catch (replyError) {
    // The interaction may have expired. Log it instead of crashing the process.
    console.error('[bot] Could not send the error reply:', replyError);
  }
}

// Finds the handler for a component by the first part of its customId ("rank:up:123" -> "rank").
async function runComponent(interaction, registry, label) {
  const handler = registry?.get(interaction.customId.split(':')[0]);

  if (!handler) return;

  try {
    await handler.execute(interaction);
  } catch (error) {
    await replyWithError(interaction, `${label} ${interaction.customId}`, error);
  }
}

async function handle(interaction) {
  if (interaction.isChatInputCommand()) {
    const command = interaction.client.commands.get(interaction.commandName);

    if (!command) {
      console.error(`[bot] No command matching "${interaction.commandName}" was found.`);
      return;
    }

    try {
      await command.execute(interaction);
    } catch (error) {
      await replyWithError(interaction, `/${interaction.commandName}`, error);
    }
    return;
  }

  if (interaction.isAutocomplete()) {
    const command = interaction.client.commands.get(interaction.commandName);

    if (!command?.autocomplete) return;

    try {
      await command.autocomplete(interaction);
    } catch (error) {
      console.error(`[bot] Autocomplete for /${interaction.commandName} failed:`, error);
    }
    return;
  }

  if (interaction.isButton()) {
    await runComponent(interaction, interaction.client.buttons, 'button');
    return;
  }

  if (interaction.isAnySelectMenu()) {
    await runComponent(interaction, interaction.client.selectMenus, 'select menu');
    return;
  }

  if (interaction.isModalSubmit()) {
    await runComponent(interaction, interaction.client.modals, 'modal');
  }
}

module.exports = {
  name: Events.InteractionCreate,

  // Each interaction runs inside its own debug context: whatever fails while handling it leaves technical notes, and the
  // replies of the bot owner carry them (see src/debug.js).
  async execute(interaction) {
    await runWithDebug(async () => {
      attachDebug(interaction);
      await handle(interaction);
    });
  },
};
