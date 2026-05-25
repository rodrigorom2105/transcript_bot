import { ChatInputCommandInteraction, GuildMember } from "discord.js";
import * as backend from "../services/backend.js";
import { logger } from "../utils/logger.js";

export type ClockAction = "CLOCKIN" | "CLOCKOUT";

const ERROR_MESSAGES: Record<string, string> = {
  already_clocked_in: "⚠️ Ya tienes un clockin activo. Haz /clockout primero.",
  not_clocked_in: "⚠️ No tienes un clockin activo. Haz /clockin primero.",
};

export async function handleClock(
  interaction: ChatInputCommandInteraction,
  action: ClockAction
): Promise<void> {
  await interaction.deferReply({ ephemeral: true });

  const userId = interaction.user.id;
  const member = interaction.member as GuildMember | null;
  const displayName = member?.displayName ?? interaction.user.username;
  const cmd = action === "CLOCKIN" ? "clockin" : "clockout";

  logger.info({ cmd, userId, displayName }, "comando ejecutado");

  let result: { status: number; data: unknown };
  try {
    result =
      action === "CLOCKIN"
        ? await backend.clockIn(userId, displayName)
        : await backend.clockOut(userId, displayName);
  } catch (err) {
    logger.error({ cmd, userId, err }, "error de red llamando al backend");
    await interaction.editReply("❌ No se pudo conectar con el servidor. Intenta de nuevo.");
    return;
  }

  const { status, data } = result;
  const body = data as Record<string, unknown>;

  if (status === 200) {
    const localTime = body.localTime as string;
    const timezone = body.timezone as string;
    const sheetsSynced = body.sheetsSynced as boolean;
    const label = action === "CLOCKIN" ? "Clockin" : "Clockout";
    const tzShort = timezone === "America/Los_Angeles" ? "Los Angeles" : timezone;
    let message = `✅ ${label} registrado a las ${localTime} (${tzShort}).`;
    if (!sheetsSynced) {
      message +=
        "\n_(sincronización a Sheets pendiente — el registro está guardado en la base de datos)_";
    }
    await interaction.editReply(message);
    return;
  }

  if (status === 409) {
    const errorCode = body.error as string;
    const msg = ERROR_MESSAGES[errorCode] ?? "⚠️ Acción no permitida en este momento.";
    await interaction.editReply(msg);
    return;
  }

  logger.error({ cmd, userId, status, body }, "respuesta inesperada del backend");
  await interaction.editReply("❌ Ocurrió un error inesperado. Intenta de nuevo.");
}
