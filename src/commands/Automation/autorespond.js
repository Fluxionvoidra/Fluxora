import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { getAutomationConfig, updateAutomationConfig } from '../../services/automation/configStore.js';
import { denyIfNoPermission, begin, respond, formatToggle } from '../../utils/automationCommand.js';

const MATCH_CHOICES = [
  { name: 'Contains', value: 'contains' },
  { name: 'Exact match', value: 'exact' },
  { name: 'Starts with', value: 'startswith' },
  { name: 'Regex', value: 'regex' },
];

export default {
  data: new SlashCommandBuilder()
    .setName('autorespond')
    .setDescription('Automatically reply when messages match a trigger.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName('add')
        .setDescription('Add an auto-respond trigger.')
        .addStringOption((option) => option.setName('trigger').setDescription('Text to look for.').setRequired(true).setMaxLength(200))
        .addStringOption((option) => option.setName('response').setDescription('Response. Supports {user}, {username}, {server}, {channel}.').setRequired(true).setMaxLength(1800))
        .addStringOption((option) => option.setName('match').setDescription('How to match the trigger (default: contains).').addChoices(...MATCH_CHOICES))
        .addBooleanOption((option) => option.setName('reply').setDescription('Reply to the message instead of sending normally (default: true).'))
    )
    .addSubcommand((sub) =>
      sub.setName('remove')
        .setDescription('Remove an auto-respond trigger.')
        .addStringOption((option) => option.setName('trigger').setDescription('Trigger text or id to remove.').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List all auto-respond triggers.'))
    .addSubcommand((sub) =>
      sub.setName('toggle')
        .setDescription('Enable or disable auto-respond.')
        .addBooleanOption((option) => option.setName('enabled').setDescription('Enable auto-respond?').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('clear').setDescription('Remove every auto-respond trigger.')),

  async execute(interaction, config, client) {
    if (await denyIfNoPermission(interaction)) return;
    if (!(await begin(interaction))) return;

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const current = await getAutomationConfig(client, guildId, 'autorespond', { force: true });

    if (sub === 'add') {
      const trigger = interaction.options.getString('trigger', true).trim();
      const response = interaction.options.getString('response', true);
      const match = interaction.options.getString('match') || 'contains';
      const reply = interaction.options.getBoolean('reply') !== false;

      if (current.triggers.length >= 25) {
        return respond(interaction, { title: 'Limit Reached', description: 'You can have at most 25 auto-respond triggers.', color: 'error' });
      }
      if (current.triggers.some((item) => item.trigger.toLowerCase() === trigger.toLowerCase() && item.match === match)) {
        return respond(interaction, { title: 'Already Exists', description: `A \`${match}\` trigger for \`${trigger}\` already exists.`, color: 'warning' });
      }
      if (match === 'regex') {
        try { new RegExp(trigger); } catch {
          return respond(interaction, { title: 'Invalid Regex', description: 'That trigger is not a valid regular expression.', color: 'error' });
        }
      }

      const updated = await updateAutomationConfig(client, guildId, 'autorespond', {
        triggers: [...current.triggers, { id: `ar_${Date.now()}`, trigger, response, match, reply }],
      });

      return respond(interaction, {
        title: 'Auto-Respond Added',
        description: `Trigger: \`${trigger}\` (${match})\nReplies: ${reply ? 'Yes' : 'No'}\n\nTotal triggers: **${updated.triggers.length}**`,
        color: 'success',
      });
    }

    if (sub === 'remove') {
      const needle = interaction.options.getString('trigger', true).trim();
      const index = current.triggers.findIndex((item) => item.id === needle || item.trigger.toLowerCase() === needle.toLowerCase());
      if (index === -1) {
        return respond(interaction, { title: 'Not Found', description: `No trigger matches \`${needle}\`.`, color: 'error' });
      }
      const triggers = current.triggers.filter((_, i) => i !== index);
      await updateAutomationConfig(client, guildId, 'autorespond', { triggers });
      return respond(interaction, { title: 'Auto-Respond Removed', description: `Removed \`${needle}\`.`, color: 'success' });
    }

    if (sub === 'toggle') {
      const enabled = interaction.options.getBoolean('enabled', true);
      await updateAutomationConfig(client, guildId, 'autorespond', { enabled });
      return respond(interaction, { title: 'Auto-Respond', description: formatToggle(enabled), color: enabled ? 'success' : 'warning' });
    }

    if (sub === 'clear') {
      await updateAutomationConfig(client, guildId, 'autorespond', { triggers: [] });
      return respond(interaction, { title: 'Auto-Respond Cleared', description: 'All triggers have been removed.', color: 'success' });
    }

    const lines = current.triggers.map((item, index) =>
      `**${index + 1}.** \`${item.trigger}\` (${item.match}) → ${item.response.replace(/\n/g, ' ').slice(0, 80)}`
    );

    return respond(interaction, {
      title: 'Auto-Respond Triggers',
      description: lines.length ? lines.join('\n').slice(0, 4000) : 'No triggers configured. Use `/autorespond add`.',
      color: 'info',
      fields: [
        { name: 'Status', value: formatToggle(current.enabled), inline: true },
        { name: 'Triggers', value: String(current.triggers.length), inline: true },
      ],
    });
  },
};
