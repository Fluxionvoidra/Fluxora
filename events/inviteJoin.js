import { Events } from 'discord.js';
import { handleInviteJoin } from '../services/automation/inviteService.js';

export default {
  name: Events.GuildMemberAdd,
  async execute(member, client) {
    await handleInviteJoin(client, member);
  },
};
