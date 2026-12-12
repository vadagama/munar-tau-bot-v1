import { ApiError } from "../../core/src/errors/api.ts";

const encoder = new TextEncoder();
const uuidPattern = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

export function telegramStartRoute(startParam: string | null): string {
  const match = startParam?.match(new RegExp(`^(request|application)_(${uuidPattern})$`, "i"));
  return match ? `#${match[1]!.toLowerCase()}s/${match[2]!.toLowerCase()}` : "#/";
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
  return { telegramId: String(id), launchHash: hash, route: telegramStartRoute(fields.get("start_param")) };
}
