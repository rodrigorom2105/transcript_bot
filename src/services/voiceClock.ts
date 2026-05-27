import { Client, VoiceState, GuildMember } from "discord.js";
import { config } from "../config.js";
import { logger } from "../utils/logger.js";
import * as backend from "./backend.js";

function getMemberInfo(state: VoiceState): { userId: string; displayName: string } | null {
  const member = state.member as GuildMember | null;
  if (!member || member.user.bot) return null;
  return {
    userId: member.id,
    displayName: member.displayName,
  };
}

async function triggerClock(
  action: "CLOCKIN" | "CLOCKOUT",
  userId: string,
  displayName: string,
  source: "voice_join" | "voice_leave" | "reconcile"
): Promise<void> {
  let result: { status: number; data: unknown };
  try {
    result =
      action === "CLOCKIN"
        ? await backend.clockIn(userId, displayName)
        : await backend.clockOut(userId, displayName);
  } catch (err) {
    logger.error({ action, userId, source, err }, "error de red al hacer auto-clock");
    return;
  }

  const { status, data } = result;
  const body = data as Record<string, unknown>;

  if (status === 200) {
    logger.info({ action, userId, displayName, source }, "auto-clock registrado");
    return;
  }

  if (status === 409) {
    // already_clocked_in / not_clocked_in — idempotent, expected
    logger.debug({ action, userId, source, error: body.error }, "auto-clock 409 ignorado");
    return;
  }

  logger.error({ action, userId, source, status, body }, "respuesta inesperada del backend en auto-clock");
}

export async function handleVoiceStateUpdate(
  oldState: VoiceState,
  newState: VoiceState
): Promise<void> {
  const wasInVoice = oldState.channelId !== null;
  const isInVoice = newState.channelId !== null;

  // Move between channels — no action
  if (wasInVoice && isInVoice) return;

  const info = getMemberInfo(newState) ?? getMemberInfo(oldState);
  if (!info) return;

  if (!wasInVoice && isInVoice) {
    await triggerClock("CLOCKIN", info.userId, info.displayName, "voice_join");
  } else if (wasInVoice && !isInVoice) {
    await triggerClock("CLOCKOUT", info.userId, info.displayName, "voice_leave");
  }
}

export async function reconcileOnStartup(client: Client): Promise<void> {
  const guild = client.guilds.cache.get(config.DISCORD_GUILD_ID);
  if (!guild) {
    logger.warn({ guildId: config.DISCORD_GUILD_ID }, "guild no encontrado en reconcileOnStartup");
    return;
  }

  const voiceMembers = guild.voiceStates.cache
    .filter((vs) => vs.channelId !== null && vs.member !== null && !vs.member.user.bot)
    .values();

  const tasks: Promise<void>[] = [];
  for (const vs of voiceMembers) {
    const member = vs.member as GuildMember;
    tasks.push(
      triggerClock("CLOCKIN", member.id, member.displayName, "reconcile")
    );
  }

  await Promise.all(tasks);
  logger.info({ count: tasks.length }, "reconciliación de voice completada");
}
