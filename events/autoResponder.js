import { Events } from 'discord.js';
import { getAutomationConfig } from '../services/automation/configStore.js';
import { logger } from '../utils/logger.js';

const MAX_RESPONSES_PER_MESSAGE = 3;

function matches(content, trigger) {
  const source = content.toLowerCase();
  const needle = trigger.trigger.toLowerCase();

  switch (trigger.match) {
    case 'exact':
      return source === needle;
    case 'startswith':
      return source.startsWith(needle);
    case 'regex':
      try {
        return new RegExp(trigger.trigger, 'i').test(content);
      } catch {
        return false;
      }
    case 'contains':
    default:
      return source.includes(needle);
  }
}

function renderResponse(template, message) {
  return template
    .replaceAll('{user}', `<@${message.author.id}>`)
    .replaceAll('{username}', message.author.username)
    .replaceAll('{server}', message.guild.name)
    .replaceAll('{channel}', `<#${message.channel.id}>`);
}

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (!message.guild || message.author.bot || !message.content) return;

      const config = await getAutomationConfig(client, message.guild.id, 'autorespond');
      if (!config.enabled || config.triggers.length === 0) return;

      let sent = 0;
      for (const trigger of config.triggers) {
        if (sent >= MAX_RESPONSES_PER_MESSAGE) break;
        if (!trigger.response) continue;
        if (!matches(message.content, trigger)) continue;

        const content = renderResponse(trigger.response, message);
        if (trigger.reply) {
          await message.reply({
            content,
            allowedMentions: { repliedUser: false },
          }).catch(() => {});
        } else {
          await message.channel.send({ content }).catch(() => {});
        }
        sent += 1;
      }
    } catch (error) {
      logger.error('Error in auto-responder:', error);
    }
  },
};
