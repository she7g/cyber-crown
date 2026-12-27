// Whether a slash command has a "reason" option that was left empty. Used when the clan requires a reason: every command
// with such an option is covered, without each one having to check it.
function isReasonMissing(interaction) {
  if (!interaction.isChatInputCommand?.()) return false;

  const command = interaction.client?.commands?.get(interaction.commandName);

  if (!command) return false;

  const definition = command.data.toJSON();
  const subcommand = interaction.options.getSubcommand(false);
  const options = subcommand ? definition.options?.find((option) => option.name === subcommand)?.options : definition.options;

  if (!options?.some((option) => option.name === 'reason')) return false;

  return !interaction.options.getString('reason')?.trim();
}

module.exports = { isReasonMissing };
