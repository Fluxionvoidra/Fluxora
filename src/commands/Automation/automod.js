import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { getAutomationConfig, updateAutomationConfig } from '../../services/automation/configStore.js';
import { denyIfNoPermission, begin, respond, formatToggle } from '../../utils/automationCommand.js';

const RULES = [
  { name: 'Discord invites', value: 'invites' },
  { name: 'External links', value: 'links' },
  { name: 'Excessive caps', value: 'caps' },
  { name: 'Message spam', value: 'spam' },
  { name: 'Mass mentions', value: 'mentions' },
  { name: 'Blocked words', value: 'words' },
];

function rulesSummary(rules) {
  return RULES.map((rule) => `${rules[rule.value] ? '✅' : '❌'} ${rule.name}`).join('\n');
}

export default {
  data: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('Configure automatic moderation rules.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName('toggle')
        .setDescription('Enable or disable auto-moderation.')
        .addBooleanOption((option) => option.setName('enabled').setDescription('Enable auto-moderation?').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('rule')
        .setDescription('Turn an individual auto-mod rule on or off.')
        .addStringOption((option) => option.setName('rule').setDescription('Rule to change.').setRequired(true).addChoices(...RULES))
        .addBooleanOption((option) => option.setName('enabled').setDescription('Enable this rule?').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('addword')
        .setDescription('Add a blocked word or phrase.')
        .addStringOption((option) => option.setName('word').setDescription('Word or phrase to block.').setRequired(true).setMaxLength(100))
    )
    .addSubcommand((sub) =>
      sub.setName('removeword')
        .setDescription('Remove a blocked word or phrase.')
        .addStringOption((option) => option.setName('word').setDescription('Word or phrase to unblock.').setRequired(true).setMaxLength(100))
    )
    .addSubcommand((sub) =>
      sub.setName('logchannel')
        .setDescription('Set or clear the auto-mod log channel.')
        .addChannelOption((option) => option.setName('channel').setDescription('Log channel (leave empty to disable logging).').addChannelTypes(ChannelType.GuildText))
    )
    .addSubcommand((sub) =>
      sub.setName('action')
        .setDescription('Choose what happens to offending messages.')
        .addStringOption((option) => option.setName('action').setDescription('Action to take.').setRequired(true).addChoices(
          { name: 'Delete message', value: 'delete' },
          { name: 'Delete + timeout', value: 'timeout' },
        ))
    )
    .addSubcommand((sub) =>
      sub.setName('timeout')
        .setDescription('Set the timeout length used by the timeout action.')
        .addIntegerOption((option) => option.setName('minutes').setDescription('Timeout length in minutes.').setRequired(true).setMinValue(1).setMaxValue(1440))
    )
    .addSubcommand((sub) =>
      sub.setName('exemptrole')
        .setDescription('Exempt a role from auto-moderation.')
        .addRoleOption((option) => option.setName('role').setDescription('Role to exempt.').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('unexemptrole')
        .setDescription('Remove a role exemption.')
        .addRoleOption((option) => option.setName('role').setDescription('Role to un-exempt.').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('exemptchannel')
        .setDescription('Exempt a channel from auto-moderation.')
        .addChannelOption((option) => option.setName('channel').setDescription('Channel to exempt.').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    )
    .addSubcommand((sub) =>
      sub.setName('unexemptchannel')
        .setDescription('Remove a channel exemption.')
        .addChannelOption((option) => option.setName('channel').setDescription('Channel to un-exempt.').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    )
    .addSubcommand((sub) => sub.setName('status').setDescription('Show the current auto-mod configuration.')),

  async execute(interaction, config, client) {
    if (await denyIfNoPermission(interaction)) return;
    if (!(await begin(interaction))) return;

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const current = await getAutomationConfig(client, guildId, 'automod', { force: true });

    switch (sub) {
      case 'toggle': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await updateAutomationConfig(client, guildId, 'automod', { enabled });
        return respond(interaction, { title: 'Auto-Moderation', description: formatToggle(enabled), color: enabled ? 'success' : 'warning' });
      }
      case 'rule': {
        const rule = interaction.options.getString('rule', true);
        const enabled = interaction.options.getBoolean('enabled', true);
        await updateAutomationConfig(client, guildId, 'automod', { rules: { [rule]: enabled } });
        return respond(interaction, { title: 'Auto-Mod Rule Updated', description: `${RULES.find((item) => item.value === rule)?.name}: ${formatToggle(enabled)}`, color: 'success' });
      }
      case 'addword': {
        const word = interaction.options.getString('word', true).trim().toLowerCase();
        if (current.words.includes(word)) {
          return respond(interaction, { title: 'Already Blocked', description: `\`${word}\` is already blocked.`, color: 'warning' });
        }
        if (current.words.length >= 200) {
          return respond(interaction, { title: 'Limit Reached', description: 'You can block at most 200 words.', color: 'error' });
        }
        await updateAutomationConfig(client, guildId, 'automod', { words: [...current.words, word] });
        return respond(interaction, { title: 'Word Blocked', description: `Added \`${word}\`.`, color: 'success' });
      }
      case 'removeword': {
        const word = interaction.options.getString('word', true).trim().toLowerCase();
        const words = current.words.filter((item) => item !== word);
        await updateAutomationConfig(client, guildId, 'automod', { words });
        return respond(interaction, { title: 'Word Unblocked', description: `Removed \`${word}\`.`, color: 'success' });
      }
      case 'logchannel': {
        const channel = interaction.options.getChannel('channel');
        await updateAutomationConfig(client, guildId, 'automod', { logChannelId: channel ? channel.id : null });
        return respond(interaction, { title: 'Log Channel Updated', description: channel ? `Logs will be sent to ${channel}.` : 'Auto-mod logging disabled.', color: 'success' });
      }
      case 'action': {
        const action = interaction.options.getString('action', true);
        await updateAutomationConfig(client, guildId, 'automod', { action });
        return respond(interaction, { title: 'Action Updated', description: action === 'timeout' ? 'Offending messages are deleted and the author is timed out.' : 'Offending messages are deleted.', color: 'success' });
      }
      case 'timeout': {
        const minutes = interaction.options.getInteger('minutes', true);
        await updateAutomationConfig(client, guildId, 'automod', { timeoutMinutes: minutes });
        return respond(interaction, { title: 'Timeout Length Updated', description: `Timeout action will last **${minutes} minute(s)**.`, color: 'success' });
      }
      case 'exemptrole': {
        const role = interaction.options.getRole('role', true);
        await updateAutomationConfig(client, guildId, 'automod', { exemptRoleIds: [...current.exemptRoleIds, role.id] });
        return respond(interaction, { title: 'Role Exempted', description: `${role} will be ignored by auto-moderation.`, color: 'success' });
      }
      case 'unexemptrole': {
        const role = interaction.options.getRole('role', true);
        await updateAutomationConfig(client, guildId, 'automod', { exemptRoleIds: current.exemptRoleIds.filter((id) => id !== role.id) });
        return respond(interaction, { title: 'Role Exemption Removed', description: `${role} is no longer exempt.`, color: 'success' });
      }
      case 'exemptchannel': {
        const channel = interaction.options.getChannel('channel', true);
        await updateAutomationConfig(client, guildId, 'automod', { exemptChannelIds: [...current.exemptChannelIds, channel.id] });
        return respond(interaction, { title: 'Channel Exempted', description: `${channel} will be ignored by auto-moderation.`, color: 'success' });
      }
      case 'unexemptchannel': {
        const channel = interaction.options.getChannel('channel', true);
        await updateAutomationConfig(client, guildId, 'automod', { exemptChannelIds: current.exemptChannelIds.filter((id) => id !== channel.id) });
        return respond(interaction, { title: 'Channel Exemption Removed', description: `${channel} is no longer exempt.`, color: 'success' });
      }
      default:
        return respond(interaction, {
          title: 'Auto-Moderation Status',
          description: rulesSummary(current.rules),
          color: 'info',
          fields: [
            { name: 'Status', value: formatToggle(current.enabled), inline: true },
            { name: 'Action', value: current.action === 'timeout' ? `Delete + ${current.timeoutMinutes}m timeout` : 'Delete', inline: true },
            { name: 'Log channel', value: current.logChannelId ? `<#${current.logChannelId}>` : 'Not set', inline: true },
            { name: 'Blocked words', value: String(current.words.length), inline: true },
            { name: 'Exempt roles', value: current.exemptRoleIds.length ? current.exemptRoleIds.map((id) => `<@&${id}>`).join(', ').slice(0, 1024) : 'None', inline: false },
            { name: 'Exempt channels', value: current.exemptChannelIds.length ? current.exemptChannelIds.map((id) => `<#${id}>`).join(', ').slice(0, 1024) : 'None', inline: false },
          ],
        });
    }
  },
};
