// antiNukeService.js
// Detects destructive actions (channel/role deletion, kicks, bans) and
// punishes the executor once they pass the configured threshold.

import { AuditLogEvent, PermissionFlagsBits } from 'discord.js';
import { getAutomationConfig } from './configStore.js';
import { sendAutomationLog } from './automationLogger.js';
import { logger } from '../../utils/logger.js';

const AUDIT_EVENT_MAP = {
  channelDelete: AuditLogEvent.ChannelDelete,
  channelCreate: AuditLogEvent.ChannelCreate,
  roleDelete: AuditLogEvent.RoleDelete,
  roleCreate: AuditLogEvent.RoleCreate,
  ban: AuditLogEvent.MemberBanAdd,
  kick: AuditLogEvent.MemberKick,
};

const ACTION_LABELS = {
  channelDelete: 'Channel deleted',
  channelCreate: 'Channel created',
  roleDelete: 'Role deleted',
  roleCreate: 'Role created',
  ban: 'Member banned',
  kick: 'Member kicked',
};

const DANGEROUS_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ManageWebhooks,
];

const violations = new Map(); // `${guildId}:${userId}` -> timestamps

function isTrusted(member, guild, config, client) {
  if (!member) return true;
  if (member.id === guild.ownerId) return true;
  if (member.id === client.user.id) return true;
  if (config.trustedUserIds.includes(member.id)) return true;
  if (config.trustedRoleIds.length > 0 && member.roles.cache.some((role) => config.trustedRoleIds.includes(role.id))) {
    return true;
  }
  return false;
}

async function resolveExecutor(guild, kind, targetId) {
  const type = AUDIT_EVENT_MAP[kind];
  if (!type) return null;

  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 10 });
    const entry = logs.entries.find((item) => {
      if (!item.executorId) return false;
      if (Date.now() - item.createdTimestamp > 20_000) return false;
      if (!targetId) return true;
      return String(item.target?.id) === String(targetId);
    });
    return entry?.executorId || null;
  } catch (error) {
    logger.debug(`Anti-nuke could not read audit logs in ${guild.id}: ${error.message}`);
    return null;
  }
}

async function punish(guild, member, config, reason) {
  if (!member) return 'Executor is no longer in the server';

  const me = guild.members.me;
  if (!me || member.id === me.id) return 'Cannot punish the bot itself';
  if (!member.manageable) return 'Target is not manageable by the bot';

  try {
    switch (config.punishment) {
      case 'ban':
        if (!me.permissions.has(PermissionFlagsBits.BanMembers)) return 'Bot lacks Ban Members';
        await member.ban({ reason, deleteMessageSeconds: 0 });
        return 'Banned';
      case 'kick':
        if (!me.permissions.has(PermissionFlagsBits.KickMembers)) return 'Bot lacks Kick Members';
        await member.kick(reason);
        return 'Kicked';
      case 'strip':
      default: {
        const dangerousRoles = member.roles.cache.filter((role) =>
          role.id !== guild.id
          && !role.managed
          && role.permissions.any(DANGEROUS_PERMISSIONS)
        );
        if (dangerousRoles.size > 0) {
          await member.roles.remove(dangerousRoles, reason);
        }
        if (me.permissions.has(PermissionFlagsBits.ModerateMembers) && member.moderatable) {
          await member.timeout(24 * 60 * 60 * 1000, reason).catch(() => {});
        }
        return `Stripped ${dangerousRoles.size} dangerous role(s) and timed out`;
      }
    }
  } catch (error) {
    logger.warn(`Anti-nuke punishment failed for ${member.id} in ${guild.id}: ${error.message}`);
    return `Failed: ${error.message}`;
  }
}

export async function handleAntiNuke({ client, guild, kind, targetId, targetLabel = null }) {
  try {
    if (!guild) return;

    const config = await getAutomationConfig(client, guild.id, 'antinuke');
    if (!config.enabled) return;

    const executorId = await resolveExecutor(guild, kind, targetId);
    if (!executorId) return;

    const member = await guild.members.fetch(executorId).catch(() => null);
    if (isTrusted(member, guild, config, client)) return;

    const key = `${guild.id}:${executorId}`;
    const now = Date.now();
    const windowMs = config.windowSeconds * 1000;
    const history = (violations.get(key) || []).filter((ts) => now - ts < windowMs);
    history.push(now);
    violations.set(key, history);

    const actionLabel = ACTION_LABELS[kind] || kind;
    const thresholdReached = history.length >= config.threshold;

    let punishmentResult = null;
    if (thresholdReached) {
      violations.set(key, []);
      punishmentResult = await punish(
        guild,
        member,
        config,
        `Anti-nuke: ${history.length} destructive actions within ${config.windowSeconds}s`,
      );
    }

    await sendAutomationLog(guild, config.logChannelId, {
      title: thresholdReached ? '🚨 Anti-Nuke Triggered' : '⚠️ Anti-Nuke Alert',
      color: thresholdReached ? 'error' : 'warning',
      description: `${actionLabel} by <@${executorId}>.`,
      fields: [
        { name: 'Executor', value: `<@${executorId}> (\`${executorId}\`)`, inline: true },
        { name: 'Action', value: actionLabel, inline: true },
        { name: 'Target', value: targetLabel || (targetId ? `\`${targetId}\`` : 'Unknown'), inline: true },
        { name: 'Count', value: `${history.length}/${config.threshold} in ${config.windowSeconds}s`, inline: true },
        { name: 'Punishment', value: thresholdReached ? (punishmentResult || 'None') : 'None (below threshold)', inline: false },
      ],
      footer: 'Anti-Nuke',
    });
  } catch (error) {
    logger.error('Error in anti-nuke handler:', error);
  }
}
