import { Events } from 'discord.js';
import { handleAntiNuke } from '../services/automation/antiNukeService.js';

export default {
  name: Events.GuildMemberRemove,
  async execute(member, client) {
    if (!member.guild) return;
    // A normal leave has no kick audit entry, so this is a no-op for those.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await handleAntiNuke({
      client,
      guild: member.guild,
      kind: 'kick',
      targetId: member.id,
      targetLabel: `${member.user.tag} (${member.id})`,
    });
  },
};
