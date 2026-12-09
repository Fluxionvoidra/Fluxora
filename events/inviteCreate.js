import { Events } from 'discord.js';
import { handleInviteCreate } from '../services/automation/inviteService.js';

export default {
  name: Events.InviteCreate,
  async execute(invite, client) {
    await handleInviteCreate(client, invite);
  },
};
