import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { getAutomationConfig, updateAutomationConfig } from '../../services/automation/configStore.js';
import { denyIfNoPermission, begin, respond, formatToggle } from '../../utils/automationCommand.js';

function parseKeywords(value) {
  return String(value || '')
    .split(',')
    .map((keyword) => keyword.trim().toLowerCase())
    .filter(Boolean);
}

export default {
  data: new SlashCommandBuilder()
    .setName('autoreact')
    .setDescription('Automatically react to messages that match keywords.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName('add')
        .setDescription('Add an auto-react trigger.')
        .addStringOption((option) => option.setName('emoji').setDescription('Emoji to react with.').setRequired(true).setMaxLength(100))
        .addStringOption((option) => option.setName('keywords').setDescription('Comma-separated keywords. Leave empty to react in the chosen channel.'))
        .addChannelOption((option) => option.setName('channel').setDescription('Only react in this channel.').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    )
    .addSubcommand((sub) =>
      sub.setName('remove')
        .setDescription('Remove an auto-react trigger.')
        .addStringOption((option) => option.setName('emoji').setDescription('Emoji or trigger id to remove.').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List all auto-react triggers.'))
    .addSubcommand((sub) =>
      sub.setName('toggle')
        .setDescription('Enable or disable auto-react.')
        .addBooleanOption((option) => option.setName('enabled').setDescription('Enable auto-react?').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('clear').setDescription('Remove every auto-react trigger.')),

  async execute(interaction, config, client) {
    if (await denyIfNoPermission(interaction)) return;
    if (!(await begin(interaction))) return;

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const current = await getAutomationConfig(client, guildId, 'autoreact', { force: true });

    if (sub === 'add') {
      const emoji = interaction.options.getString('emoji', true).trim();
      const keywords = parseKeywords(interaction.options.getString('keywords'));
      const channel = interaction.options.getChannel('channel');

      if (keywords.length === 0 && !channel) {
        return respond(interaction, { title: 'Keywords Required', description: 'Provide keywords, or pick a channel if you want to react to every message there.', color: 'error' });
      }
      if (current.triggers.length >= 25) {
        return respond(interaction, { title: 'Limit Reached', description: 'You can have at most 25 auto-react triggers.', color: 'error' });
      }

      const updated = await updateAutomationConfig(client, guildId, 'autoreact', {
        triggers: [...current.triggers, {
          id: `arr_${Date.now()}`,
          emoji,
          keywords,
          channelIds: channel ? [channel.id] : [],
        }],
      });

      return respond(interaction, {
        title: 'Auto-React Added',
        description: [
          `Emoji: ${emoji}`,
          `Keywords: ${keywords.length ? keywords.map((word) => `\`${word}\``).join(', ') : 'Every message in the selected channel'}`,
          `Channel: ${channel ? channel.toString() : 'All channels'}`,
          `Total triggers: **${updated.triggers.length}**`,
        ].join('\n'),
        color: 'success',
      });
    }

    if (sub === 'remove') {
      const needle = interaction.options.getString('emoji', true).trim();
      const index = current.triggers.findIndex((item) => item.id === needle || item.emoji === needle);
      if (index === -1) {
        return respond(interaction, { title: 'Not Found', description: `No auto-react trigger matches \`${needle}\`.`, color: 'error' });
      }
      const triggers = current.triggers.filter((_, i) => i !== index);
      await updateAutomationConfig(client, guildId, 'autoreact', { triggers });
      return respond(interaction, { title: 'Auto-React Removed', description: `Removed \`${needle}\`.`, color: 'success' });
    }

    if (sub === 'toggle') {
      const enabled = interaction.options.getBoolean('enabled', true);
      await updateAutomationConfig(client, guildId, 'autoreact', { enabled });
      return respond(interaction, { title: 'Auto-React', description: formatToggle(enabled), color: enabled ? 'success' : 'warning' });
    }

    if (sub === 'clear') {
      await updateAutomationConfig(client, guildId, 'autoreact', { triggers: [] });
      return respond(interaction, { title: 'Auto-React Cleared', description: 'All triggers have been removed.', color: 'success' });
    }

    const lines = current.triggers.map((item, index) => {
      const keywords = item.keywords.length ? item.keywords.map((word) => `\`${word}\``).join(', ') : 'any message';
      const channels = item.channelIds.length ? item.channelIds.map((id) => `<#${id}>`).join(', ') : 'all channels';
      return `**${index + 1}.** ${item.emoji} → ${keywords} (${channels})`;
    });

    return respond(interaction, {
      title: 'Auto-React Triggers',
      description: lines.length ? lines.join('\n').slice(0, 4000) : 'No triggers configured. Use `/autoreact add`.',
      color: 'info',
      fields: [
        { name: 'Status', value: formatToggle(current.enabled), inline: true },
        { name: 'Triggers', value: String(current.triggers.length), inline: true },
      ],
    });
  },
};
