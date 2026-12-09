import { Events } from 'discord.js';
import { handleInviteDelete } from '../services/automation/inviteService.js';

export default {
  name: Events.InviteDelete,
  async execute(invite, client) {
    await handleInviteDelete(client, invite);
  },
};
