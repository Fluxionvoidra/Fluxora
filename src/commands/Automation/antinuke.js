import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { getAutomationConfig, updateAutomationConfig } from '../../services/automation/configStore.js';
import { denyIfNoPermission, begin, respond, formatToggle } from '../../utils/automationCommand.js';

export default {
  data: new SlashCommandBuilder()
    .setName('antinuke')
    .setDescription('Protect the server from mass destructive actions.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName('toggle')
        .setDescription('Enable or disable anti-nuke.')
        .addBooleanOption((option) => option.setName('enabled').setDescription('Enable anti-nuke?').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('config')
        .setDescription('Configure the anti-nuke threshold, window, punishment or log channel.')
        .addIntegerOption((option) => option.setName('threshold').setDescription('Actions before punishment (default 3).').setMinValue(1).setMaxValue(25))
        .addIntegerOption((option) => option.setName('window').setDescription('Detection window in seconds (default 15).').setMinValue(5).setMaxValue(600))
        .addStringOption((option) => option.setName('punishment').setDescription('Punishment for the executor.').addChoices(
          { name: 'Strip dangerous roles + timeout', value: 'strip' },
          { name: 'Kick', value: 'kick' },
          { name: 'Ban', value: 'ban' },
        ))
        .addChannelOption((option) => option.setName('log_channel').setDescription('Channel for anti-nuke alerts.').addChannelTypes(ChannelType.GuildText))
    )
    .addSubcommand((sub) =>
      sub.setName('trust')
        .setDescription('Trust a user so anti-nuke ignores them.')
        .addUserOption((option) => option.setName('user').setDescription('User to trust.').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('untrust')
        .setDescription('Remove a trusted user.')
        .addUserOption((option) => option.setName('user').setDescription('User to untrust.').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('trustrole')
        .setDescription('Trust a role so anti-nuke ignores its members.')
        .addRoleOption((option) => option.setName('role').setDescription('Role to trust.').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('untrustrole')
        .setDescription('Remove a trusted role.')
        .addRoleOption((option) => option.setName('role').setDescription('Role to untrust.').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('status').setDescription('Show the current anti-nuke configuration.')),

  async execute(interaction, config, client) {
    if (await denyIfNoPermission(interaction)) return;
    if (!(await begin(interaction))) return;

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const current = await getAutomationConfig(client, guildId, 'antinuke', { force: true });

    switch (sub) {
      case 'toggle': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await updateAutomationConfig(client, guildId, 'antinuke', { enabled });
        return respond(interaction, {
          title: 'Anti-Nuke',
          description: formatToggle(enabled),
          color: enabled ? 'success' : 'warning',
          fields: enabled ? [{ name: 'Reminder', value: 'The bot needs **View Audit Log**, **Manage Roles**, and the relevant punishment permissions (Kick/Ban) to protect the server.', inline: false }] : [],
        });
      }
      case 'config': {
        const patch = {};
        const threshold = interaction.options.getInteger('threshold');
        const window = interaction.options.getInteger('window');
        const punishment = interaction.options.getString('punishment');
        const logChannel = interaction.options.getChannel('log_channel');

        if (threshold !== null) patch.threshold = threshold;
        if (window !== null) patch.windowSeconds = window;
        if (punishment) patch.punishment = punishment;
        if (logChannel) patch.logChannelId = logChannel.id;

        if (Object.keys(patch).length === 0) {
          return respond(interaction, { title: 'Nothing to Change', description: 'Provide at least one setting to update.', color: 'warning' });
        }

        const updated = await updateAutomationConfig(client, guildId, 'antinuke', patch);
        return respond(interaction, {
          title: 'Anti-Nuke Updated',
          description: [
            `Threshold: **${updated.threshold}** action(s)`,
            `Window: **${updated.windowSeconds}s**`,
            `Punishment: **${updated.punishment}**`,
            `Log channel: ${updated.logChannelId ? `<#${updated.logChannelId}>` : 'Not set'}`,
          ].join('\n'),
          color: 'success',
        });
      }
      case 'trust': {
        const user = interaction.options.getUser('user', true);
        if (current.trustedUserIds.includes(user.id)) {
          return respond(interaction, { title: 'Already Trusted', description: `${user} is already trusted.`, color: 'warning' });
        }
        await updateAutomationConfig(client, guildId, 'antinuke', { trustedUserIds: [...current.trustedUserIds, user.id] });
        return respond(interaction, { title: 'User Trusted', description: `${user} is now exempt from anti-nuke.`, color: 'success' });
      }
      case 'untrust': {
        const user = interaction.options.getUser('user', true);
        await updateAutomationConfig(client, guildId, 'antinuke', { trustedUserIds: current.trustedUserIds.filter((id) => id !== user.id) });
        return respond(interaction, { title: 'User Untrusted', description: `${user} is no longer exempt.`, color: 'success' });
      }
      case 'trustrole': {
        const role = interaction.options.getRole('role', true);
        if (current.trustedRoleIds.includes(role.id)) {
          return respond(interaction, { title: 'Already Trusted', description: `${role} is already trusted.`, color: 'warning' });
        }
        await updateAutomationConfig(client, guildId, 'antinuke', { trustedRoleIds: [...current.trustedRoleIds, role.id] });
        return respond(interaction, { title: 'Role Trusted', description: `${role} members are now exempt from anti-nuke.`, color: 'success' });
      }
      case 'untrustrole': {
        const role = interaction.options.getRole('role', true);
        await updateAutomationConfig(client, guildId, 'antinuke', { trustedRoleIds: current.trustedRoleIds.filter((id) => id !== role.id) });
        return respond(interaction, { title: 'Role Untrusted', description: `${role} members are no longer exempt.`, color: 'success' });
      }
      default:
        return respond(interaction, {
          title: 'Anti-Nuke Status',
          description: [
            `**Status:** ${formatToggle(current.enabled)}`,
            `**Threshold:** ${current.threshold} action(s)`,
            `**Window:** ${current.windowSeconds}s`,
            `**Punishment:** ${current.punishment}`,
            `**Log channel:** ${current.logChannelId ? `<#${current.logChannelId}>` : 'Not set'}`,
          ].join('\n'),
          color: 'info',
          fields: [
            { name: 'Trusted users', value: current.trustedUserIds.length ? current.trustedUserIds.map((id) => `<@${id}>`).join(', ').slice(0, 1024) : 'None', inline: false },
            { name: 'Trusted roles', value: current.trustedRoleIds.length ? current.trustedRoleIds.map((id) => `<@&${id}>`).join(', ').slice(0, 1024) : 'None', inline: false },
          ],
        });
    }
  },
};
