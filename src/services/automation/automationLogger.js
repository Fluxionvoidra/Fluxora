// automationLogger.js
// Small shared helper for sending embeds to a configured automation log channel.

import { EmbedBuilder } from 'discord.js';
import { getColor } from '../../config/bot.js';
import { logger } from '../../utils/logger.js';

function trim(value, max = 1024) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

export async function sendAutomationLog(guild, channelId, { title, description = null, color = 'info', fields = [], footer = null }) {
  if (!guild || !channelId) return null;

  try {
    const channel = guild.channels.cache.get(channelId)
      || await guild.channels.fetch(channelId).catch(() => null);

    if (!channel || !channel.isTextBased?.()) {
      return null;
    }

    const me = guild.members.me;
    const permissions = me ? channel.permissionsFor(me) : null;
    if (!permissions?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
      return null;
    }

    const embed = new EmbedBuilder()
      .setTitle(trim(title, 256))
      .setColor(getColor(color))
      .setTimestamp();

    if (description) embed.setDescription(trim(description, 4096));
    if (fields.length > 0) {
      embed.addFields(fields.slice(0, 25).map((field) => ({
        name: trim(field.name, 256),
        value: trim(field.value, 1024),
        inline: Boolean(field.inline),
      })));
    }
    if (footer) embed.setFooter({ text: trim(footer, 2048) });

    return await channel.send({ embeds: [embed] });
  } catch (error) {
    logger.debug(`Could not send automation log to ${channelId} in ${guild.id}: ${error.message}`);
    return null;
  }
}

export async function notifyChannel(channel, text) {
  if (!channel?.isTextBased?.()) return null;
  try {
    return await channel.send({ content: text });
  } catch {
    return null;
  }
}
