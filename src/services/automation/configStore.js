// configStore.js
// Storage + caching for the automation systems (auto-respond, auto-react,
// auto-moderation, anti-nuke and invite tracking). Each section is stored
// under its own guild key so a single section can be updated in isolation.

import { logger } from '../../utils/logger.js';

const CACHE_TTL_MS = 15_000;

const DEFAULT_CONFIGS = {
  autorespond: {
    enabled: false,
    // { id, trigger, response, match: 'contains'|'exact'|'startswith'|'regex', reply: boolean }
    triggers: [],
  },
  autoreact: {
    enabled: false,
    // { id, emoji, keywords: string[], channelIds: string[] }
    triggers: [],
  },
  automod: {
    enabled: false,
    logChannelId: null,
    action: 'delete', // 'delete' | 'timeout'
    timeoutMinutes: 10,
    exemptRoleIds: [],
    exemptChannelIds: [],
    rules: {
      invites: true,
      links: false,
      caps: false,
      spam: true,
      mentions: false,
      words: true,
    },
    words: [],
  },
  antinuke: {
    enabled: false,
    logChannelId: null,
    threshold: 3,
    windowSeconds: 15,
    punishment: 'strip', // 'strip' | 'kick' | 'ban'
    trustedUserIds: [],
    trustedRoleIds: [],
  },
  invites: {
    enabled: false,
    logChannelId: null,
    minAccountAgeDays: 7,
  },
};

const cache = new Map(); // `${guildId}:${section}` -> { value, expiresAt }

function storageKey(guildId, section) {
  return `guild:${guildId}:automation:${section}`;
}

function cacheKey(guildId, section) {
  return `${guildId}:${section}`;
}

function uniqueStrings(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item) => typeof item === 'string' && item.length > 0))];
}

export function getDefaultConfig(section) {
  return structuredClone(DEFAULT_CONFIGS[section]);
}

export function normalizeConfig(section, raw) {
  const defaults = getDefaultConfig(section);
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const normalized = { ...defaults, ...raw };

  switch (section) {
    case 'autorespond':
      normalized.triggers = Array.isArray(raw.triggers)
        ? raw.triggers
            .filter((trigger) => trigger && typeof trigger.trigger === 'string' && trigger.trigger.length > 0)
            .map((trigger, index) => ({
              id: typeof trigger.id === 'string' && trigger.id ? trigger.id : `ar_${index}_${Date.now()}`,
              trigger: trigger.trigger,
              response: typeof trigger.response === 'string' ? trigger.response : '',
              match: ['contains', 'exact', 'startswith', 'regex'].includes(trigger.match)
                ? trigger.match
                : 'contains',
              reply: trigger.reply !== false,
            }))
        : [];
      break;

    case 'autoreact':
      normalized.triggers = Array.isArray(raw.triggers)
        ? raw.triggers
            .filter((trigger) => trigger && typeof trigger.emoji === 'string' && trigger.emoji.length > 0)
            .map((trigger, index) => ({
              id: typeof trigger.id === 'string' && trigger.id ? trigger.id : `arr_${index}_${Date.now()}`,
              emoji: trigger.emoji,
              keywords: uniqueStrings(trigger.keywords),
              channelIds: uniqueStrings(trigger.channelIds),
            }))
        : [];
      break;

    case 'automod':
      normalized.logChannelId = typeof raw.logChannelId === 'string' ? raw.logChannelId : null;
      normalized.action = raw.action === 'timeout' ? 'timeout' : 'delete';
      normalized.timeoutMinutes = Number.isFinite(Number(raw.timeoutMinutes))
        ? Math.min(Math.max(Number(raw.timeoutMinutes), 1), 1440)
        : 10;
      normalized.exemptRoleIds = uniqueStrings(raw.exemptRoleIds);
      normalized.exemptChannelIds = uniqueStrings(raw.exemptChannelIds);
      normalized.words = uniqueStrings(raw.words).map((word) => word.toLowerCase());
      normalized.rules = {
        ...defaults.rules,
        ...(raw.rules && typeof raw.rules === 'object' ? raw.rules : {}),
      };
      for (const key of Object.keys(normalized.rules)) {
        normalized.rules[key] = Boolean(normalized.rules[key]);
      }
      break;

    case 'antinuke':
      normalized.logChannelId = typeof raw.logChannelId === 'string' ? raw.logChannelId : null;
      normalized.threshold = Number.isFinite(Number(raw.threshold))
        ? Math.min(Math.max(Math.trunc(Number(raw.threshold)), 1), 25)
        : 3;
      normalized.windowSeconds = Number.isFinite(Number(raw.windowSeconds))
        ? Math.min(Math.max(Math.trunc(Number(raw.windowSeconds)), 5), 600)
        : 15;
      normalized.punishment = ['strip', 'kick', 'ban'].includes(raw.punishment) ? raw.punishment : 'strip';
      normalized.trustedUserIds = uniqueStrings(raw.trustedUserIds);
      normalized.trustedRoleIds = uniqueStrings(raw.trustedRoleIds);
      break;

    case 'invites':
      normalized.logChannelId = typeof raw.logChannelId === 'string' ? raw.logChannelId : null;
      normalized.minAccountAgeDays = Number.isFinite(Number(raw.minAccountAgeDays))
        ? Math.min(Math.max(Math.trunc(Number(raw.minAccountAgeDays)), 0), 365)
        : 7;
      break;

    default:
      break;
  }

  normalized.enabled = Boolean(normalized.enabled);
  return normalized;
}

export async function getAutomationConfig(client, guildId, section, { force = false } = {}) {
  if (!guildId) return getDefaultConfig(section);

  const key = cacheKey(guildId, section);
  const cached = cache.get(key);
  if (!force && cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const raw = await client.db.get(storageKey(guildId, section));
    const value = normalizeConfig(section, raw);
    cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  } catch (error) {
    logger.error(`Failed to load automation config (${section}) for guild ${guildId}:`, error);
    return getDefaultConfig(section);
  }
}

export async function saveAutomationConfig(client, guildId, section, config) {
  const value = normalizeConfig(section, config);
  await client.db.set(storageKey(guildId, section), value);
  cache.set(cacheKey(guildId, section), { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

export async function updateAutomationConfig(client, guildId, section, patch) {
  const current = await getAutomationConfig(client, guildId, section, { force: true });
  const merged = {
    ...current,
    ...patch,
    rules: patch?.rules ? { ...current.rules, ...patch.rules } : current.rules,
  };
  return saveAutomationConfig(client, guildId, section, merged);
}

export function invalidateAutomationConfig(guildId, section) {
  cache.delete(cacheKey(guildId, section));
}
