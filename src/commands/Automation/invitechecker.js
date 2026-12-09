import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { getAutomationConfig, updateAutomationConfig } from '../../services/automation/configStore.js';
import {
  getInviteStats,
  getInviteLeaderboard,
  getInviteRecords,
  resetInviteData,
  seedGuildInvites,
} from '../../services/automation/inviteService.js';
import { denyIfNoPermission, begin, respond, formatToggle } from '../../utils/automationCommand.js';

function formatDate(value) {
  if (!value) return 'Never';
  const time = Math.floor(new Date(value).getTime() / 1000);
  return Number.isFinite(time) ? `<t:${time}:R>` : 'Unknown';
}

export default {
  data: new SlashCommandBuilder()
    .setName('invitechecker')
    .setDescription('Track invites and flag newly created accounts.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub.setName('toggle')
        .setDescription('Enable or disable invite tracking.')
        .addBooleanOption((option) => option.setName('enabled').setDescription('Enable invite tracking?').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('logchannel')
        .setDescription('Set or clear the invite log channel.')
        .addChannelOption((option) => option.setName('channel').setDescription('Log channel (leave empty to disable logging).').addChannelTypes(ChannelType.GuildText))
    )
    .addSubcommand((sub) =>
      sub.setName('minage')
        .setDescription('Flag accounts younger than this many days.')
        .addIntegerOption((option) => option.setName('days').setDescription('Minimum account age in days (0 disables flagging).').setRequired(true).setMinValue(0).setMaxValue(365))
    )
    .addSubcommand((sub) =>
      sub.setName('check')
        .setDescription('Check a member\'s invite statistics.')
        .addUserOption((option) => option.setName('user').setDescription('User to check.').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('leaderboard').setDescription('Show the top inviters.'))
    .addSubcommand((sub) => sub.setName('recent').setDescription('Show the most recent tracked joins.'))
    .addSubcommand((sub) => sub.setName('reseed').setDescription('Rebuild the invite use cache (run after adding invites manually).'))
    .addSubcommand((sub) => sub.setName('reset').setDescription('Delete all invite statistics for this server.')),

  async execute(interaction, config, client) {
    if (await denyIfNoPermission(interaction)) return;
    if (!(await begin(interaction))) return;

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const current = await getAutomationConfig(client, guildId, 'invites', { force: true });

    switch (sub) {
      case 'toggle': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await updateAutomationConfig(client, guildId, 'invites', { enabled });
        if (enabled) await seedGuildInvites(client, interaction.guild);
        return respond(interaction, { title: 'Invite Checker', description: formatToggle(enabled), color: enabled ? 'success' : 'warning' });
      }
      case 'logchannel': {
        const channel = interaction.options.getChannel('channel');
        await updateAutomationConfig(client, guildId, 'invites', { logChannelId: channel ? channel.id : null });
        return respond(interaction, { title: 'Log Channel Updated', description: channel ? `Invite logs will be sent to ${channel}.` : 'Invite logging disabled.', color: 'success' });
      }
      case 'minage': {
        const days = interaction.options.getInteger('days', true);
        await updateAutomationConfig(client, guildId, 'invites', { minAccountAgeDays: days });
        return respond(interaction, {
          title: 'Minimum Account Age Updated',
          description: days === 0 ? 'New-account flagging is disabled.' : `Accounts younger than **${days} day(s)** will be flagged.`,
          color: 'success',
        });
      }
      case 'check': {
        const user = interaction.options.getUser('user', true);
        const stats = await getInviteStats(client, guildId, user.id);
        const records = await getInviteRecords(client, guildId, null, 250);
        const invited = records.filter((record) => record.inviterId === user.id).slice(0, 5);

        return respond(interaction, {
          title: `Invite Stats — ${user.username}`,
          color: 'info',
          description: [
            `**Joins:** ${stats.joins}`,
            `**Fake / flagged:** ${stats.fake}`,
            `**Leaves:** ${stats.leaves}`,
            `**Last invite:** ${formatDate(stats.lastInviteAt)}`,
          ].join('\n'),
          fields: invited.length ? [{
            name: 'Recent invites',
            value: invited.map((record) => `• <@${record.userId}> ${record.flagged ? '⚠️' : ''} ${formatDate(record.joinedAt)}`).join('\n').slice(0, 1024),
            inline: false,
          }] : [],
        });
      }
      case 'leaderboard': {
        const leaders = await getInviteLeaderboard(client, guildId, 10);
        return respond(interaction, {
          title: 'Invite Leaderboard',
          color: 'info',
          description: leaders.length
            ? leaders.map((entry, index) => `**${index + 1}.** <@${entry.userId}> — ${entry.joins} join(s)${entry.fake ? ` (${entry.fake} flagged)` : ''}`).join('\n')
            : 'No invites tracked yet. Once invite tracking is enabled and members join, stats will appear here.',
        });
      }
      case 'recent': {
        const records = await getInviteRecords(client, guildId, null, 10);
        return respond(interaction, {
          title: 'Recent Invite Joins',
          color: 'info',
          description: records.length
            ? records.map((record) => `• <@${record.userId}> invited by ${record.inviterId ? `<@${record.inviterId}>` : 'unknown'} ${record.flagged ? '⚠️' : ''} — ${formatDate(record.joinedAt)}`).join('\n').slice(0, 4000)
            : 'No joins tracked yet.',
        });
      }
      case 'reseed': {
        const cache = await seedGuildInvites(client, interaction.guild);
        return respond(interaction, {
          title: 'Invite Cache Rebuilt',
          description: cache ? `Cached **${Object.keys(cache).length}** invite(s).` : 'Could not read invites. Check the bot\'s **Manage Server** permission.',
          color: cache ? 'success' : 'error',
        });
      }
      default:
        await resetInviteData(client, guildId);
        return respond(interaction, { title: 'Invite Data Reset', description: 'All invite statistics and history for this server have been deleted.', color: 'success' });
    }
  },
};
