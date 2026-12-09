// inviteService.js
// Invite attribution, account-age checking and per-inviter statistics.

import { getAutomationConfig } from './configStore.js';
import { sendAutomationLog } from './automationLogger.js';
import { logger } from '../../utils/logger.js';

const CACHE_KEY = (guildId) => `guild:${guildId}:automation:invites:cache`;
const COUNTS_KEY = (guildId) => `guild:${guildId}:automation:invites:counts`;
const RECORDS_KEY = (guildId) => `guild:${guildId}:automation:invites:records`;
const KNOWN_KEY = (guildId) => `guild:${guildId}:automation:invites:known`;

const MAX_RECORDS = 250;

async function readMap(client, key) {
  const value = await client.db.get(key);
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

async function readRecords(client, key) {
  const value = await client.db.get(key);
  return Array.isArray(value) ? value : [];
}

function accountAgeDays(user) {
  const created = user?.createdTimestamp || Date.now();
  return Math.max(0, Math.floor((Date.now() - created) / 86_400_000));
}

function emptyCounts() {
  return { joins: 0, leaves: 0, fake: 0, lastInviteAt: null };
}

export async function seedGuildInvites(client, guild) {
  try {
    const invites = await guild.invites.fetch();
    const cache = {};
    for (const invite of invites.values()) {
      cache[invite.code] = invite.uses ?? 0;
    }
    await client.db.set(CACHE_KEY(guild.id), cache);
    return cache;
  } catch (error) {
    logger.debug(`Invite cache seed failed for guild ${guild.id}: ${error.message}`);
    return null;
  }
}

export async function handleInviteCreate(client, invite) {
  if (!invite.guild) return;
  const cache = await readMap(client, CACHE_KEY(invite.guild.id));
  cache[invite.code] = invite.uses ?? 0;
  await client.db.set(CACHE_KEY(invite.guild.id), cache);
}

export async function handleInviteDelete(client, invite) {
  if (!invite.guild) return;
  const cache = await readMap(client, CACHE_KEY(invite.guild.id));
  delete cache[invite.code];
  await client.db.set(CACHE_KEY(invite.guild.id), cache);
}

export async function handleInviteJoin(client, member) {
  try {
    const { guild, user } = member;
    const config = await getAutomationConfig(client, guild.id, 'invites');
    if (!config.enabled) return;

    let cache = await client.db.get(CACHE_KEY(guild.id));
    let currentInvites;
    try {
      currentInvites = await guild.invites.fetch();
    } catch (error) {
      logger.debug(`Invite check skipped for guild ${guild.id}: ${error.message}`);
      return;
    }

    const current = {};
    for (const invite of currentInvites.values()) {
      current[invite.code] = invite.uses ?? 0;
    }

    // No baseline yet: store the current state and report an unknown source.
    if (!cache || typeof cache !== 'object') {
      await client.db.set(CACHE_KEY(guild.id), current);
      cache = current;
    }

    let usedCode = null;
    let usedInvite = null;
    for (const invite of currentInvites.values()) {
      const previous = Number(cache[invite.code] ?? 0);
      if ((invite.uses ?? 0) > previous) {
        usedCode = invite.code;
        usedInvite = invite;
        break;
      }
    }

    await client.db.set(CACHE_KEY(guild.id), current);

    const inviter = usedInvite?.inviter || null;
    const ageDays = accountAgeDays(user);
    const known = await readMap(client, KNOWN_KEY(guild.id));
    const isNewMember = !known[user.id];
    const flagged = Boolean(isNewMember && ageDays < config.minAccountAgeDays);
    known[user.id] = true;

    const counts = await readMap(client, COUNTS_KEY(guild.id));
    if (inviter) {
      const entry = { ...emptyCounts(), ...(counts[inviter.id] || {}) };
      entry.joins += 1;
      if (flagged) entry.fake += 1;
      entry.lastInviteAt = new Date().toISOString();
      counts[inviter.id] = entry;
    }

    const records = await readRecords(client, RECORDS_KEY(guild.id));
    records.unshift({
      userId: user.id,
      userTag: user.tag,
      inviterId: inviter?.id || null,
      inviterTag: inviter?.tag || null,
      code: usedCode,
      joinedAt: new Date().toISOString(),
      accountAgeDays: ageDays,
      flagged,
    });

    await Promise.all([
      client.db.set(COUNTS_KEY(guild.id), counts),
      client.db.set(KNOWN_KEY(guild.id), known),
      client.db.set(RECORDS_KEY(guild.id), records.slice(0, MAX_RECORDS)),
    ]);

    await sendAutomationLog(guild, config.logChannelId, {
      title: flagged ? '⚠️ Suspicious Invite Join' : '📥 Invite Join',
      color: flagged ? 'warning' : 'success',
      description: `${user} joined the server.`,
      fields: [
        { name: 'Member', value: `${user.tag} (${user.id})`, inline: true },
        { name: 'Account age', value: `${ageDays} day(s)`, inline: true },
        { name: 'Invited by', value: inviter ? `${inviter.tag} (${inviter.id})` : 'Unknown (no matching invite)', inline: true },
        { name: 'Invite code', value: usedCode ? `\`${usedCode}\`` : 'Unknown', inline: true },
        { name: 'Flag', value: flagged ? `Account younger than ${config.minAccountAgeDays} day(s)` : 'Clean', inline: true },
      ],
      footer: 'Invite Checker',
    });
  } catch (error) {
    logger.error('Error in invite join tracking:', error);
  }
}

export async function getInviteStats(client, guildId, userId) {
  const counts = await readMap(client, COUNTS_KEY(guildId));
  return { ...emptyCounts(), ...(counts[userId] || {}) };
}

export async function getInviteLeaderboard(client, guildId, limit = 10) {
  const counts = await readMap(client, COUNTS_KEY(guildId));
  return Object.entries(counts)
    .map(([userId, stats]) => ({ userId, ...emptyCounts(), ...stats }))
    .sort((a, b) => b.joins - a.joins)
    .slice(0, limit);
}

export async function getInviteRecords(client, guildId, userId = null, limit = 10) {
  const records = await readRecords(client, RECORDS_KEY(guildId));
  const filtered = userId ? records.filter((record) => record.userId === userId) : records;
  return filtered.slice(0, limit);
}

export async function resetInviteData(client, guildId) {
  await Promise.all([
    client.db.delete(COUNTS_KEY(guildId)),
    client.db.delete(RECORDS_KEY(guildId)),
    client.db.delete(KNOWN_KEY(guildId)),
    client.db.delete(CACHE_KEY(guildId)),
  ]);
}
