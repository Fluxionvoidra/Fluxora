import { Events } from 'discord.js';
import { getAutomationConfig } from '../services/automation/configStore.js';
import { logger } from '../utils/logger.js';

const MAX_REACTIONS_PER_MESSAGE = 3;

function triggerMatches(message, trigger) {
  if (trigger.channelIds.length > 0 && !trigger.channelIds.includes(message.channel.id)) {
    return false;
  }

  if (trigger.keywords.length === 0) {
    // Without keywords we only react when a channel filter is configured.
    return trigger.channelIds.length > 0;
  }

  const content = message.content.toLowerCase();
  return trigger.keywords.some((keyword) => content.includes(keyword.toLowerCase()));
}

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message.guild || message.author.bot || !message.content) return;

      const config = await getAutomationConfig(client, message.guild.id, 'autoreact');
      if (!config.enabled || config.triggers.length === 0) return;

      let reacted = 0;
      for (const trigger of config.triggers) {
        if (reacted >= MAX_REACTIONS_PER_MESSAGE) break;
        if (!triggerMatches(message, trigger)) continue;

        const ok = await message.react(trigger.emoji)
          .then(() => true)
          .catch((error) => {
            logger.debug(`Auto-react failed for emoji "${trigger.emoji}": ${error.message}`);
            return false;
          });

        if (ok) reacted += 1;
      }
    } catch (error) {
      logger.error('Error in auto-reactor:', error);
    }
  },
};
