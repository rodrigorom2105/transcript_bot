import {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  EmbedBuilder,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "../config.js";
import * as backend from "../services/backend.js";
import { logger } from "../utils/logger.js";

const PERIOD_LABELS: Record<backend.BillingPeriod, string> = {
  month: "mes",
  year: "año",
  once: "único",
};

export const data = new SlashCommandBuilder()
  .setName("venta")
  .setDescription("Registra una venta cerrada")
  .addNumberOption((opt) =>
    opt
      .setName("monto")
      .setDescription("Monto vendido, solo número. Ej: 100")
      .setRequired(true)
      .setMinValue(0.01)
  )
  .addStringOption((opt) =>
    opt
      .setName("periodo")
      .setDescription("Periodo de cobro")
      .setRequired(true)
      .addChoices(
        { name: "Mensual", value: "month" },
        { name: "Anual", value: "year" },
        { name: "Único", value: "once" }
      )
  )
  .addStringOption((opt) =>
    opt
      .setName("empresa")
      .setDescription("Empresa. Ej: AME")
      .setRequired(true)
      .setAutocomplete(true)
  )
  .addStringOption((opt) =>
    opt
      .setName("producto")
      .setDescription("Producto. Ej: IUL")
      .setRequired(true)
      .setAutocomplete(true)
  )
  .addStringOption((opt) =>
    opt
      .setName("firma")
      .setDescription("IMM, UW o fecha YYYY-MM-DD")
      .setRequired(true)
  )
  .addStringOption((opt) =>
    opt
      .setName("cliente")
      .setDescription("Nombre del cliente")
      .setRequired(true)
  );

function isValidSignature(value: string): boolean {
  const normalized = value.trim().toUpperCase();
  return normalized === "IMM" || normalized === "UW" || /^\d{4}-\d{2}-\d{2}$/.test(normalized) || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(normalized);
}

function money(amountCents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountCents / 100);
}

function errorMessage(error: string): string {
  switch (error) {
    case "invalid_company": return "Empresa no válida. Usa una empresa del catálogo.";
    case "invalid_product": return "Producto no válido para esa empresa.";
    case "invalid_signature_input": return "Firma/follow-up inválido. Usa IMM, UW o una fecha YYYY-MM-DD.";
    case "invalid_amount": return "Monto inválido.";
    case "invalid_client_name": return "El nombre del cliente no puede estar vacío.";
    case "duplicate_sale": return "Esta venta ya fue registrada previamente.";
    default: return "No pude registrar la venta. Revisa los datos e intenta de nuevo.";
  }
}

async function fetchCatalog(): Promise<backend.SalesCatalog | null> {
  const { status, data } = await backend.getSalesCatalog();
  if (status !== 200) return null;
  return data as backend.SalesCatalog;
}

export async function autocomplete(interaction: AutocompleteInteraction): Promise<void> {
  try {
    const focused = interaction.options.getFocused(true);
    const catalog = await fetchCatalog();
    if (!catalog) {
      await interaction.respond([]);
      return;
    }

    const q = String(focused.value ?? "").toLowerCase();
    if (focused.name === "empresa") {
      await interaction.respond(
        catalog.companies
          .filter((c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
          .slice(0, 25)
          .map((c) => ({ name: c.name === c.code ? c.code : `${c.code} - ${c.name}`, value: c.code }))
      );
      return;
    }

    if (focused.name === "producto") {
      const companyCode = interaction.options.getString("empresa")?.trim().toUpperCase();
      const companies = companyCode ? catalog.companies.filter((c) => c.code === companyCode) : catalog.companies;
      const products = companies.flatMap((c) => c.products.map((p) => ({ ...p, companyCode: c.code })));
      await interaction.respond(
        products
          .filter((p) => p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
          .slice(0, 25)
          .map((p) => ({ name: `${p.companyCode}/${p.code}`, value: p.code }))
      );
      return;
    }

    await interaction.respond([]);
  } catch (err) {
    logger.error({ err }, "error en autocomplete de venta");
    await interaction.respond([]).catch(() => undefined);
  }
}

export async function execute(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ ephemeral: false });

  if (!config.SALES_ENABLED) {
    await interaction.editReply("El registro de ventas está deshabilitado temporalmente.");
    return;
  }

  if (config.SALES_CHANNEL_ID && interaction.channelId !== config.SALES_CHANNEL_ID) {
    await interaction.editReply(`Usa este comando en el canal configurado de ventas: <#${config.SALES_CHANNEL_ID}>.`);
    return;
  }

  const amount = interaction.options.getNumber("monto", true);
  const billingPeriod = interaction.options.getString("periodo", true) as backend.BillingPeriod;
  const companyCode = interaction.options.getString("empresa", true).trim().toUpperCase();
  const productCode = interaction.options.getString("producto", true).trim().toUpperCase();
  const signatureInput = interaction.options.getString("firma", true).trim().toUpperCase();
  const clientName = interaction.options.getString("cliente", true).trim();

  if (!isValidSignature(signatureInput)) {
    await interaction.editReply("Firma/follow-up inválido. Usa `IMM`, `UW` o una fecha `YYYY-MM-DD`.");
    return;
  }

  if (!clientName) {
    await interaction.editReply("El nombre del cliente no puede estar vacío.");
    return;
  }

  try {
    const { status, data } = await backend.createSale({
      discordInteractionId: interaction.id,
      discordMessageId: null,
      discordGuildId: interaction.guildId,
      discordChannelId: interaction.channelId,
      agentDiscordUserId: interaction.user.id,
      agentDisplayName: interaction.member && "displayName" in interaction.member ? interaction.member.displayName : interaction.user.displayName,
      companyCode,
      productCode,
      amount,
      currency: "USD",
      billingPeriod,
      signatureInput,
      clientName,
      rawText: null,
    });

    if (status === 200) {
      const { sale } = data as backend.CreateSaleSuccess;
      const embed = new EmbedBuilder()
        .setTitle("✅ Venta registrada")
        .addFields(
          { name: "Agente", value: sale.agentDisplayName, inline: true },
          { name: "Cliente", value: sale.clientName, inline: true },
          { name: "Producto", value: `${sale.companyCode}/${sale.productCode}`, inline: true },
          { name: "Monto", value: `${money(sale.amountCents, sale.currency)}/${PERIOD_LABELS[sale.billingPeriod]}`, inline: true },
          { name: "Firma/follow-up", value: sale.signatureDate ?? sale.signatureStatus, inline: true },
        )
        .setTimestamp(new Date(sale.soldAt));
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    const body = data as { error?: string };
    await interaction.editReply(errorMessage(body.error ?? "unknown"));
  } catch (err) {
    logger.error({ err, cmd: "venta", userId: interaction.user.id }, "error registrando venta");
    await interaction.editReply("Ocurrió un error al registrar la venta. Intenta de nuevo.");
  }
}
