import type { Actor } from "../pdp/types.ts";
import { ApiError } from "../errors/api.ts";
import type { DbExecutor } from "./client.ts";
import { invalid, jsonValue } from "../validation.ts";

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map((
        [k, v],
      ) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")
    }}`;
  }
  return JSON.stringify(value) ?? "null";
}
export async function idempotent<T>(
  exec: DbExecutor,
  actor: Actor,
  endpoint: string,
  key: unknown,
  body: unknown,
  fn: () => Promise<T>,
  authorizeReplay?: (response: T) => Promise<unknown>,
): Promise<T> {
  if (typeof key !== "string" || !key.trim() || key.length > 200) {
    invalid("Нужен Idempotency-Key (до 200 символов)");
  }
  const scope = `${actor.person.id}:${endpoint}`;
  await exec.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
    `${scope}:${key}`,
  ]);
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(canonical(body)),
      ),
    ),
  ).map((n) => n.toString(16).padStart(2, "0")).join("");
  const [old] = await exec.query<{ request_hash: string; response: unknown }>(
    "select request_hash,response from idempotency_key where key=$1 and endpoint=$2",
    [key, scope],
  );
  if (old) {
    if (old.request_hash !== hash) throw new ApiError("IDEMPOTENCY_CONFLICT");
    const response = jsonValue<T>(old.response);
    await authorizeReplay?.(response);
    return response;
  }
  const response = await fn();
  await exec.query(
    "insert into idempotency_key(key,endpoint,request_hash,response,status) values ($1,$2,$3,$4::text::jsonb,200)",
    [key, scope, hash, JSON.stringify(response)],
  );
  return response;
}
