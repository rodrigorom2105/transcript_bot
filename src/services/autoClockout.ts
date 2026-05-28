import { Client, GuildMember } from "discord.js";
import cron from "node-cron";
import { config } from "../config.js";
import { logger } from "../utils/logger.js";
import * as backend from "./backend.js";

async function runAutoClockout(client: Client): Promise<void> {
  logger.info("auto-clockout iniciado");

  // Paso 1: registrar clockout de todos los agentes con turno abierto
  let clockOutAllResult: { status: number; data: unknown };
  try {
    clockOutAllResult = await backend.clockOutAll();
  } catch (err) {
    logger.error({ err }, "auto-clockout: error de red llamando a /clock/out-all — abortando kick");
    return;
  }

  const { status, data } = clockOutAllResult;
  const body = data as Record<string, unknown>;

  if (status !== 200) {
    logger.error({ status, body }, "auto-clockout: respuesta inesperada de /clock/out-all — abortando kick");
    return;
  }

  logger.info({ count: body.count }, "auto-clockout: clockouts registrados en backend");

  // Paso 2: kickear a todos los miembros en voz (solo una vez confirmado el paso 1)
  const guild = client.guilds.cache.get(config.DISCORD_GUILD_ID);
  if (!guild) {
    logger.warn({ guildId: config.DISCORD_GUILD_ID }, "auto-clockout: guild no encontrado");
    return;
  }

  const voiceMembers = guild.voiceStates.cache
    .filter((vs) => vs.channelId !== null && vs.member !== null && !vs.member.user.bot)
    .map((vs) => vs.member as GuildMember);

  if (voiceMembers.length === 0) {
    logger.info("auto-clockout: ningún agente en voz, no hay kicks necesarios");
    return;
  }

  const kicks = voiceMembers.map(async (member) => {
    try {
      await member.voice.disconnect();
    } catch (err) {
      logger.warn({ userId: member.id, displayName: member.displayName, err }, "auto-clockout: no se pudo kickear a miembro de voz");
    }
  });

  await Promise.all(kicks);
  logger.info({ kicked: voiceMembers.length }, "auto-clockout: agentes kickeados de voz");
}

export function scheduleAutoClockout(client: Client): void {
  cron.schedule(
    "12 22 * * *",
    () => {
      runAutoClockout(client).catch((err) => {
        logger.error({ err }, "auto-clockout: error inesperado");
      });
    },
    { timezone: "America/Los_Angeles" }
  );

  logger.info("auto-clockout programado para las 22:12 America/Los_Angeles");
}
