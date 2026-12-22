import { residentCardRoute } from "../../core/src/bot/resident-card-route.ts";
import { residentInviteToken } from "../../core/src/bot/text.ts";
import { ApiError } from "../../core/src/errors/api.ts";

const encoder = new TextEncoder();
export function telegramStartRoute(startParam: string | null): string {
  return residentCardRoute(startParam) || "#/";
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

export async function verifyLaunch(raw: unknown, botToken: string, now = Date.now()) {
  if (typeof raw !== "string" || raw.length > 16384) throw new ApiError("UNAUTHENTICATED");
  const fields = new URLSearchParams(raw);
  const keys = [...fields.keys()];
  const hash = fields.get("hash");
  const date = fields.get("auth_date") ?? "";
  if (new Set(keys).size !== keys.length || !hash || !/^[0-9a-f]{64}$/.test(hash) || !/^\d{1,12}$/.test(date)) {
    throw new ApiError("UNAUTHENTICATED");
  }
  const age = Math.floor(now / 1000) - Number(date);
  if (age < -30 || age > 300) throw new ApiError("UNAUTHENTICATED");

  fields.delete("hash");
  fields.sort();
  const data = [...fields].map(([key, value]) => `${key}=${value}`).join("\n");
  const key = await crypto.subtle.importKey("raw", encoder.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const secret = await crypto.subtle.sign("HMAC", key, encoder.encode(botToken));
  const verifyKey = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(hash.match(/../g)!, (pair) => Number.parseInt(pair, 16));
  if (!await crypto.subtle.verify("HMAC", verifyKey, bytes, encoder.encode(data))) throw new ApiError("UNAUTHENTICATED");

  let id: unknown;
  try {
    id = JSON.parse(fields.get("user") ?? "{}").id;
  } catch {
    throw new ApiError("UNAUTHENTICATED");
  }
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new ApiError("UNAUTHENTICATED");
  const startParam = fields.get("start_param");
  return {
    telegramId: String(id), launchHash: hash, route: telegramStartRoute(startParam),
    inviteToken: residentInviteToken(startParam),
  };
}
