import { Events, PermissionFlagsBits } from 'discord.js';
import { getAutomationConfig } from '../services/automation/configStore.js';
import { sendAutomationLog } from '../services/automation/automationLogger.js';
import { logger } from '../utils/logger.js';

const INVITE_REGEX = /(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/[a-z0-9-]+/i;
const LINK_REGEX = /https?:\/\/[^\s]+/i;
const SPAM_WINDOW_MS = 5_000;
const SPAM_MAX_MESSAGES = 5;
const MENTION_LIMIT = 5;
const CAPS_MIN_LENGTH = 10;
const CAPS_RATIO = 0.7;

const spamTracker = new Map(); // `${guildId}:${userId}` -> number[] (timestamps)

function analyzeMessage(message, config) {
  const violations = [];
  const content = message.content || '';

  if (config.rules.invites && INVITE_REGEX.test(content)) {
    violations.push('Discord invite link');
  }

  if (config.rules.links && LINK_REGEX.test(content)) {
    violations.push('External link');
  }

  if (config.rules.caps) {
    const letters = content.replace(/[^a-z]/gi, '');
    if (letters.length >= CAPS_MIN_LENGTH) {
      const uppercase = content.replace(/[^A-Z]/g, '').length;
      if (uppercase / letters.length >= CAPS_RATIO) {
        violations.push('Excessive caps');
      }
    }
  }

  if (config.rules.mentions) {
    const mentionCount = message.mentions.users.size + message.mentions.roles.size;
    if (mentionCount >= MENTION_LIMIT) {
      violations.push(`Mass mentions (${mentionCount})`);
    }
  }

  if (config.rules.words && config.words.length > 0) {
    const lower = content.toLowerCase();
    const hit = config.words.find((word) => lower.includes(word));
    if (hit) {
      violations.push(`Blocked word: ${hit}`);
    }
  }

  if (config.rules.spam) {
    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const history = (spamTracker.get(key) || []).filter((ts) => now - ts < SPAM_WINDOW_MS);
    history.push(now);
    spamTracker.set(key, history);

    if (history.length >= SPAM_MAX_MESSAGES) {
      violations.push(`Message spam (${history.length} in ${SPAM_WINDOW_MS / 1000}s)`);
      spamTracker.set(key, []);
    }
  }

  return violations;
}

function isExempt(member, config) {
  if (!member) return true;
  if (member.id === member.client.user.id) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return true;
  if (config.exemptRoleIds.length > 0 && member.roles.cache.some((role) => config.exemptRoleIds.includes(role.id))) {
    return true;
  }
  return false;
}

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message.guild || message.author.bot || !message.content) return;

      const config = await getAutomationConfig(client, message.guild.id, 'automod');
      if (!config.enabled) return;
      if (config.exemptChannelIds.includes(message.channel.id)) return;

      const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
      if (isExempt(member, config)) return;

      const violations = analyzeMessage(message, config);
      if (violations.length === 0) return;

      const deleted = await message.delete()
        .then(() => true)
        .catch((error) => {
          logger.warn(`Auto-mod could not delete message ${message.id}: ${error.message}`);
          return false;
        });

      let timeoutApplied = false;
      if (config.action === 'timeout' && member?.moderatable) {
        timeoutApplied = await member.timeout(config.timeoutMinutes * 60_000, `Auto-moderation: ${violations.join(', ')}`)
          .then(() => true)
          .catch((error) => {
            logger.warn(`Auto-mod could not timeout ${member.id}: ${error.message}`);
            return false;
          });
      }

      await sendAutomationLog(message.guild, config.logChannelId, {
        title: 'Auto-Moderation Action',
        color: 'warning',
        description: `Message by ${message.author} was removed in ${message.channel}.`,
        fields: [
          { name: 'User', value: `${message.author.tag} (${message.author.id})`, inline: true },
          { name: 'Channel', value: `${message.channel}`, inline: true },
          { name: 'Deleted', value: deleted ? 'Yes' : 'No', inline: true },
          { name: 'Timeout', value: timeoutApplied ? `${config.timeoutMinutes} minute(s)` : 'No', inline: true },
          { name: 'Violations', value: violations.join('\n'), inline: false },
          { name: 'Content', value: message.content.slice(0, 1000) || '*empty*', inline: false },
        ],
        footer: 'Auto-Moderation',
      });

      if (deleted) {
        const warning = await message.channel.send({
          content: `⚠️ ${message.author}, your message was removed: **${violations[0]}**.`,
        }).catch(() => null);
        if (warning) {
          setTimeout(() => warning.delete().catch(() => {}), 6000).unref?.();
        }
      }
    } catch (error) {
      logger.error('Error in auto-moderation:', error);
    }
  },
};
