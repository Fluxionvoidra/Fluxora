// Shared helpers for the automation slash commands.

import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { InteractionHelper } from './interactionHelper.js';
import { createEmbed } from './embeds.js';

export function hasManageGuild(interaction) {
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

export async function denyIfNoPermission(interaction) {
  if (hasManageGuild(interaction)) return false;

  await InteractionHelper.safeReply(interaction, {
    embeds: [createEmbed({
      title: 'Permission Required',
      description: 'You need the **Manage Server** permission to manage automation settings.',
      color: 'error',
    })],
    flags: MessageFlags.Ephemeral,
  }).catch(() => {});
  return true;
}

export async function begin(interaction) {
  return InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
}

export async function respond(interaction, { title, description = '', color = 'info', fields = [], footer = null }) {
  return InteractionHelper.safeEditReply(interaction, {
    embeds: [createEmbed({ title, description, color, fields, footer })],
  });
}

export function formatToggle(value) {
  return value ? '✅ Enabled' : '❌ Disabled';
}

export function chunkLines(lines, emptyText = 'Nothing configured yet.') {
  return lines.length > 0 ? lines.join('\n') : emptyText;
}

export function shortId(value, max = 60) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}
