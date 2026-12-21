import { consumeRateLimit } from "../../core/src/domains/requests/rate-limit.ts";
import { createFileStorage } from "../_shared/file-storage.ts";
import type { FileStorage } from "../../core/src/domains/requests/files.ts";
// Зависимости функции api (ADR-003: env передаётся источником значений,
// ядро не знает о рантайме). В тестах подставляются in-memory фейки ядра и
// подставка env; в проде defaultDeps собирает SQL-репозитории над общим
// клиентом postgres.js.

import {
  createDbClient,
  type DbClient,
} from "../../core/src/db/client.ts";
import { isFrankfurtDemo, optionalEnv, requireEnv, type EnvSource } from "../../core/src/config/env.ts";
import { buildJwtKeys, type JwtVerifyKey } from "../../core/src/auth/jwt.ts";
import { SqlAdminRepo } from "../../core/src/domains/admin/repo.ts";
import type { AdminRepo } from "../../core/src/domains/admin/port.ts";
import { SqlAuditRepo } from "../../core/src/domains/audit/repo.ts";
import type { AuditReadRepo } from "../../core/src/domains/audit/port.ts";
import { SqlAssistantRepo } from "../../core/src/domains/assistant/repo.ts";
import type { AssistantDeps } from "../../core/src/domains/assistant/service.ts";
import type { SystemRolePolicy } from "../../core/src/domains/admin/system-roles.ts";
import { isUuid } from "../../core/src/bot/text.ts";

export interface ApiDeps extends Omit<AssistantDeps, "db" | "audit" | "admin"> {
  systemRoles?: SystemRolePolicy;
  demoEnvironment?: boolean;
  demoTechAdminOwnerId?: string;
  rateLimit?: (profileId:string)=>Promise<void>;
  storage?: FileStorage;
  readGuidePhoto?: (name: string) => Promise<Response>;
  residentBotUsername?: string;
  residentRegistrationTerms?: { version: string; ru: string; kk: string };
  /** Ключи проверки подписи JWT из JWKS (Supabase Auth; SUPABASE_JWKS инжектируется платформой). */
  jwtKeys: readonly JwtVerifyKey[];
  /** Разрешённый origin кабинета; undefined — разрешён localhost (dev). */
  cabinetOrigin: string | undefined;
  /** Исполнитель и владелец транзакций. */
  db: DbClient;
  admin: AdminRepo;
  audit: AuditReadRepo;
  /** Сервисный секрет учёта расхода ассистента (X_ASSISTANT_SECRET). */
  assistantSecret?: string;
  /** Независимое подтверждение Worker при выдаче ключа провайдера (ADR-029). */
  assistantRuntimeSecret?: string;
}

let sharedDb: DbClient | undefined;

/** Клиент БД на время жизни изолята функции (singleton, план VS-1).
 *
 * Пул ограничен на изолят: на стенде Supabase max_connections = 60, а каждый
 * изолят держит собственный пул — без idle_timeout простаивающие соединения
 * копятся по изолятам и исчерпывают слоты (500 при отказе в коннекте,
 * инцидент 2026-10-17). idle_timeout закрывает соединение после 10 с простоя;
 * max: 2 достаточно — конвейер запроса идёт последовательно.
 */
function sharedDbClient(connectionString: string): DbClient {
  if (!sharedDb) {
    // prepare: false задан в createDbClient — пулер транзакций Supabase.
    sharedDb = createDbClient(connectionString, { max: 2, idleTimeout: 10 });
  }
  return sharedDb;
}

/** Зависимости из env. Отсутствие обязательных — ConfigError (500 INTERNAL). */
export async function defaultDeps(env: EnvSource): Promise<ApiDeps> {
  const version = optionalEnv(env, "RESIDENT_REGISTRATION_TERMS_VERSION");
  const ru = optionalEnv(env, "RESIDENT_REGISTRATION_TERMS_RU");
  const kk = optionalEnv(env, "RESIDENT_REGISTRATION_TERMS_KK");
  const demoEnvironment = isFrankfurtDemo(env);
  const ownerPersonId = optionalEnv(env, "SYSTEM_ROLE_OWNER_PERSON_ID");
  const operatorPersonId = optionalEnv(env, "SYSTEM_ROLE_OPERATOR_PERSON_ID");
  return {
    demoEnvironment,
    demoTechAdminOwnerId: demoEnvironment && ownerPersonId && isUuid(ownerPersonId)
      ? ownerPersonId : undefined,
    systemRoles: ownerPersonId && operatorPersonId &&
        isUuid(ownerPersonId) && isUuid(operatorPersonId) && ownerPersonId !== operatorPersonId
      ? { ownerPersonId, operatorPersonId, demo: demoEnvironment }
      : undefined,
    residentBotUsername: optionalEnv(env, "TELEGRAM_BOT_USERNAME"),
    residentRegistrationTerms: version && ru && kk ? { version, ru, kk } : undefined,
    // SUPABASE_JWKS и SUPABASE_DB_URL инжектируются платформой (документация
    // Supabase, Default secrets); CABINET_ORIGIN — наш секрет функции.
    jwtKeys: await buildJwtKeys(requireEnv(env, "SUPABASE_JWKS")),
    cabinetOrigin: optionalEnv(env, "CABINET_ORIGIN"),
    rateLimit: profileId=>consumeRateLimit(sharedDbClient(requireEnv(env,"SUPABASE_DB_URL")),profileId),
    storage: createFileStorage(env),
    readGuidePhoto: name => {
      const url = new URL("/storage/v1/object/staff-guide/b60613ff/" + name + ".webp", requireEnv(env, "SUPABASE_URL"));
      const key = requireEnv(env, "SUPABASE_SERVICE_ROLE_KEY");
      return fetch(url, { headers: { apikey: key, authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(10000) });
    },
    db: sharedDbClient(requireEnv(env, "SUPABASE_DB_URL")),
    admin: new SqlAdminRepo(),
    audit: new SqlAuditRepo(),
    assistant: new SqlAssistantRepo(),
    assistantSecret: optionalEnv(env, "X_ASSISTANT_SECRET"),
    assistantRuntimeSecret: optionalEnv(env, "ASSISTANT_RUNTIME_SECRET"),
    keySecret: optionalEnv(env, "ASSISTANT_API_KEY_SECRET"),
  };
}
