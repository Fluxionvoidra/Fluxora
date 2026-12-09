import { Events } from 'discord.js';
import { handleAntiNuke } from '../services/automation/antiNukeService.js';

export default {
  name: Events.RoleDelete,
  async execute(role, client) {
    if (!role.guild) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await handleAntiNuke({
      client,
      guild: role.guild,
      kind: 'roleDelete',
      targetId: role.id,
      targetLabel: `@${role.name}`,
    });
  },
};
