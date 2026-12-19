import { ApiError } from "../errors/api.ts";

const encoder = new TextEncoder();
const launchLifetimeSeconds = 300;
const futureToleranceSeconds = 30;
const digestPattern = /^[a-f0-9]{64}$/;

async function hmacKey(secret: Uint8Array<ArrayBuffer>) {
  return await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function parseHash(value: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export async function verifyTelegramLaunch(raw: unknown, botToken: string, now: Date) {
  if (typeof raw !== "string" || !raw.length || raw.length > 8192) throw new ApiError("UNAUTHENTICATED");
  const params = new URLSearchParams(raw);
  const fields = new Map<string, string>();
  for (const [key, value] of params) {
    if (!/^[a-zA-Z0-9_]+$/.test(key) || fields.has(key) || /[\u0000\r\n]/.test(value)) {
      throw new ApiError("UNAUTHENTICATED");
    }
    fields.set(key, value);
  }
  const hash = fields.get("hash") ?? "";
  const authDate = fields.get("auth_date") ?? "";
  if (!digestPattern.test(hash) || !/^\d{1,12}$/.test(authDate)) throw new ApiError("UNAUTHENTICATED");
  const age = Math.floor(now.getTime() / 1000) - Number(authDate);
  if (age > launchLifetimeSeconds || age < -futureToleranceSeconds) throw new ApiError("UNAUTHENTICATED");

  fields.delete("hash");
  const canonical = [...fields.keys()].sort().map(key => `${key}=${fields.get(key)}`).join("\n");
  const tagKey = await hmacKey(encoder.encode("WebAppData"));
  const secretKey = await crypto.subtle.sign("HMAC", tagKey, encoder.encode(botToken));
  const signingKey = await hmacKey(new Uint8Array(secretKey));
  if (!await crypto.subtle.verify("HMAC", signingKey, parseHash(hash), encoder.encode(canonical))) {
    throw new ApiError("UNAUTHENTICATED");
  }

  let user: { id?: unknown; is_bot?: unknown };
  try {
    user = JSON.parse(fields.get("user") ?? "") as typeof user;
  } catch {
    throw new ApiError("UNAUTHENTICATED");
  }
  if (!user || !Number.isSafeInteger(user.id) || Number(user.id) <= 0 || user.is_bot === true) {
    throw new ApiError("UNAUTHENTICATED");
  }
  const start = fields.get("start_param");
  return {
    telegramId: String(user.id),
    launchHash: hash,
    startParam: start && /^[A-Za-z0-9_-]{1,128}$/.test(start) ? start : null,
  };
}

export async function miniAppToken(secret: string, launchHash: string, nonce: unknown) {
  if (typeof nonce !== "string" || !digestPattern.test(nonce)) throw new ApiError("VALIDATION_FAILED", "Некорректный exchange_nonce");
  const key = await hmacKey(encoder.encode(secret));
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(`resident-mini-app-v1:${launchHash}:${nonce}`)));
}

export async function miniAppTokenHash(token: string) {
  if (!digestPattern.test(token)) throw new ApiError("UNAUTHENTICATED");
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}
