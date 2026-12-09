import { Events } from 'discord.js';
import { handleAntiNuke } from '../services/automation/antiNukeService.js';

export default {
  name: Events.GuildBanAdd,
  async execute(ban, client) {
    if (!ban.guild) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await handleAntiNuke({
      client,
      guild: ban.guild,
      kind: 'ban',
      targetId: ban.user.id,
      targetLabel: `${ban.user.tag} (${ban.user.id})`,
    });
  },
};
