import { Events } from 'discord.js';
import { handleAntiNuke } from '../services/automation/antiNukeService.js';

export default {
  name: Events.ChannelDelete,
  async execute(channel, client) {
    if (!channel.guild) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await handleAntiNuke({
      client,
      guild: channel.guild,
      kind: 'channelDelete',
      targetId: channel.id,
      targetLabel: `#${channel.name}`,
    });
  },
};
