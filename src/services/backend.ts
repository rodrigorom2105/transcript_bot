import axios from "axios";
import { config } from "../config.js";

export type AskResponse200 = { answer: string };
export type AskResponse503 = { error: "llm_unavailable" };

export type StatusResponse200Active = {
  active: true;
  sessionId: string;
  startedAt: string;
};
export type StatusResponse200Inactive = { active: false };

const client = axios.create({
  baseURL: config.BACKEND_URL,
  timeout: 150_000,
  headers: { "X-Internal-Secret": config.INTERNAL_SECRET },
  validateStatus: () => true,
});

export async function ask(
  discordUserId: string,
  question: string
): Promise<{ status: number; data: unknown }> {
  const res = await client.post<unknown>("/ask", { discordUserId, question });
  return { status: res.status, data: res.data };
}

export async function status(
  discordUserId: string
): Promise<{ status: number; data: unknown }> {
  const res = await client.get<unknown>(`/status/${discordUserId}`);
  return { status: res.status, data: res.data };
}

export type ClockSuccess = {
  localTime: string;
  timezone: string;
  sheetsSynced: boolean;
};
export type ClockConflict = { error: "already_clocked_in" | "not_clocked_in" };

export async function clockIn(
  discordUserId: string,
  displayName: string
): Promise<{ status: number; data: unknown }> {
  const res = await client.post<unknown>("/clock/in", { discordUserId, displayName });
  return { status: res.status, data: res.data };
}

export async function clockOut(
  discordUserId: string,
  displayName: string
): Promise<{ status: number; data: unknown }> {
  const res = await client.post<unknown>("/clock/out", { discordUserId, displayName });
  return { status: res.status, data: res.data };
}

export type ClockOutAllSuccess = {
  clockedOut: { discordUserId: string; displayName: string; localTime: string }[];
  count: number;
};

export async function clockOutAll(): Promise<{ status: number; data: unknown }> {
  const res = await client.post<unknown>("/clock/out-all", {});
  return { status: res.status, data: res.data };
}

export type BillingPeriod = "once" | "month" | "year";

export type SalesCatalog = {
  companies: {
    id: number;
    code: string;
    name: string;
    products: { id: number; code: string; name: string }[];
  }[];
  followupCodes: { code: string; label: string }[];
};

export type CreateSalePayload = {
  discordInteractionId?: string;
  discordMessageId?: string | null;
  discordGuildId?: string | null;
  discordChannelId?: string | null;
  agentDiscordUserId: string;
  agentDisplayName: string;
  companyCode: string;
  productCode: string;
  amount: number;
  currency: string;
  billingPeriod: BillingPeriod;
  signatureInput: string;
  clientName: string;
  rawText?: string | null;
};

export type CreateSaleSuccess = {
  sale: {
    id: number;
    agentDisplayName: string;
    companyCode: string;
    productCode: string;
    clientName: string;
    amountCents: number;
    currency: string;
    billingPeriod: BillingPeriod;
    signatureStatus: string;
    signatureDate: string | null;
    soldAt: string;
  };
};

export async function getSalesCatalog(): Promise<{ status: number; data: unknown }> {
  const res = await client.get<unknown>("/sales/catalog");
  return { status: res.status, data: res.data };
}

export async function createSale(payload: CreateSalePayload): Promise<{ status: number; data: unknown }> {
  const res = await client.post<unknown>("/sales", payload);
  return { status: res.status, data: res.data };
}
