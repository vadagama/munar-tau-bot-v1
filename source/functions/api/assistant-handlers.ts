// Эндпоинты assistant (ADR-021, план S0.3): настройки (GET/PUT), свой доступ
// (settings/me), расход (usage), выдача runtime-token только Worker (ADR-029).

import { timingSafeEqual } from "node:crypto";
import type { Route } from "./handlers.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { ASSISTANT_RUNTIME_HEADER, isRuntimeSecret } from "../../core/src/domains/assistant/runtime-auth.ts";
import {
  assistantSettingsView,
  assistantUsage,
  assistantUsageHistory,
  clearAssistantSession,
  issueRuntimeToken,
  myAssistantAccess,
  saveAssistantSettings,
} from "../../core/src/domains/assistant/service.ts";

const read = "assistant.settings.read" as const;
const edit = "assistant.settings.edit" as const;
const usageRead = "assistant.usage.read" as const;

export const ASSISTANT_ROUTES: Route[] = [
  {
    method: "GET",
    path: "/v1/assistant/settings",
    action: read,
    evaluateAs: "effective",
    handler: async (c) => ({ body: await assistantSettingsView(c.deps, c.actor) }),
  },
  {
    method: "PUT",
    path: "/v1/assistant/settings",
    action: edit,
    evaluateAs: "effective",
    handler: async (c) => ({
      body: await saveAssistantSettings(
        c.deps,
        c.actor,
        c.body,
        c.request.headers.get("idempotency-key"),
      ),
    }),
  },
  {
    method: "GET",
    path: "/v1/assistant/settings/me",
    action: usageRead,
    evaluateAs: "effective",
    resource: (c) => ({ profileId: c.actor.profile.id }),
    handler: async (c) => ({ body: await myAssistantAccess(c.deps, c.actor) }),
  },
  {
    method: "GET",
    path: "/v1/assistant/usage",
    action: usageRead,
    evaluateAs: "effective",
    resource: (c) => ({ profileId: c.url.searchParams.get("profile_id") ?? c.actor.profile.id }),
    handler: async (c) => ({
      body: await assistantUsage(
        c.deps,
        c.actor,
        c.url.searchParams.get("profile_id") ?? undefined,
      ),
    }),
  },
  {
    method: "GET",
    path: "/v1/assistant/usage/history",
    action: usageRead,
    evaluateAs: "effective",
    resource: (c) => ({ profileId: c.url.searchParams.get("profile_id") ?? c.actor.profile.id }),
    handler: async (c) => ({
      body: await assistantUsageHistory(
        c.deps,
        c.actor,
        c.url.searchParams.get("profile_id") ?? undefined,
        c.url.searchParams.get("granularity") ?? undefined,
      ),
    }),
  },
  {
    method: "POST",
    path: "/v1/assistant/runtime-token",
    action: "assistant.use",
    evaluateAs: "effective",
    handler: async (c) => {
      // JWT и PDP уже проверены. До расшифровки дополнительно проверяем Worker.
      const expected = c.deps.assistantRuntimeSecret;
      const supplied = c.request.headers.get(ASSISTANT_RUNTIME_HEADER);
      const encoder = new TextEncoder();
      if (
        !isRuntimeSecret(expected, c.deps.assistantSecret) ||
        !isRuntimeSecret(supplied) ||
        !timingSafeEqual(encoder.encode(expected), encoder.encode(supplied))
      ) {
        throw new ApiError("FORBIDDEN");
      }
      return { body: await issueRuntimeToken(c.deps, c.actor) };
    },
  },
  {
    method: "POST",
    path: "/v1/assistant/clear",
    action: "assistant.use",
    evaluateAs: "effective",
    resource: (c) => ({ profileId: c.actor.profile.id }),
    handler: async (c) => ({
      body: await clearAssistantSession(c.deps, c.actor, c.request.headers.get("idempotency-key")),
    }),
  },
];
