import { ApiError } from "../../core/src/errors/api.ts";
import type { DbExecutor } from "../../core/src/db/client.ts";
import type { Actor } from "../../core/src/pdp/types.ts";
import { lockAudience } from "../../core/src/domains/registry/audience-lock.ts";
import { submitRegistration } from "../../core/src/domains/registrations/service.ts";
import {
  manageRegistration,
  withdrawUnconfirmedRegistration,
} from "../../core/src/domains/registrations/management.ts";
import {
  jsonValue,
  normalizePhone,
  type Row,
} from "../../core/src/domains/registry/validation.ts";
import { corsHeaders, jsonResponse, readJsonBody } from "./http.ts";
import type { ApiDeps } from "./deps.ts";
import {
  limitResidentRegistration,
  residentRegistrationActor,
  verifiedResidentIdentity,
} from "./resident-registration-auth.ts";

export const RESIDENT_REGISTRATION = "/v1/resident/registration";
export const RESIDENT_REGISTRATION_METHODS = ["GET", "POST", "PATCH", "DELETE"];

const EDITABLE = [
  "approved",
  "pending_review",
  "need_clarification",
  "rejected",
];

async function primaryRegistration(
  exec: DbExecutor,
  telegramId: string,
  actor: Actor | null,
) {
  const [row] = await exec.query<Row>(
    `select id, person_id, state, version, draft, confirmed_draft, decided_reason, total_due_at,
            updated_at, reactivating,
            exists (select 1 from staff_assignment a
              where a.person_id=registration.person_id and a.status='active'
                and a.role in ('chairman','tech_admin')) as protected_staff
       from registration
      where telegram_user_id=$1 and premises_id is null and superseded_by is null and is_test=$2
        and ($3::uuid is null or person_id is null or person_id=$3)
      order by (state <> 'withdrawn') desc, created_at desc, id desc limit 1`,
    [telegramId, actor?.person.isTest ?? false, actor?.person.id ?? null],
  );
  return row;
}

function allowedActions(row: Row | undefined, actor: Actor | null) {
  return {
    submit: actor === null && (!row || row.state === "withdrawn"),
    edit: Boolean(
      row && (!row.person_id || actor || row.reactivating) &&
        EDITABLE.includes(String(row.state)) &&
        (!row.total_due_at || row.state === "approved"),
    ),
    delete: Boolean(
      row && row.state !== "withdrawn" && !row.protected_staff &&
        (!row.person_id ||
          (actor ? row.person_id === actor.person.id : row.reactivating)),
    ),
  };
}

function statusBody(
  row: Row | undefined,
  actor: Actor | null,
  terms: ApiDeps["residentRegistrationTerms"],
) {
  const draft = row ? jsonValue<Row>(row.draft) : null;
  return {
    access: actor !== null,
    language: actor?.profile.language ?? draft?.language ?? null,
    registration: row
      ? {
        state: row.state,
        version: row.version,
        full_name: draft?.full_name ?? null,
        phone_e164: draft?.phone_e164 ?? null,
        language: draft?.language ?? null,
        decided_reason: row.state === "withdrawn" ? null : row.decided_reason,
        updated_at: row.updated_at,
        correction_pending: row.confirmed_draft != null &&
          row.state !== "approved",
      }
      : null,
    actions: allowedActions(row, actor),
    terms: terms ?? null,
  };
}

function parseMutation(method: string, body: Row) {
  const fields = method === "DELETE"
    ? ["expected_version"]
    : ["full_name", "phone_e164", "language", "consent", "terms_version"];
  if (method === "PATCH") fields.push("expected_version");
  if (Object.keys(body).some((key) => !fields.includes(key))) {
    throw new ApiError("VALIDATION_FAILED");
  }
  if (
    method !== "POST" &&
    (!Number.isSafeInteger(body.expected_version) ||
      Number(body.expected_version) < 1)
  ) {
    throw new ApiError("VALIDATION_FAILED", "Нужна версия анкеты");
  }
  if (method === "DELETE") {
    return { expected_version: Number(body.expected_version) };
  }
  const name = typeof body.full_name === "string" ? body.full_name.trim() : "";
  if (
    !name || name.length > 250 ||
    !["ru", "kk"].includes(String(body.language)) ||
    body.consent !== true || typeof body.terms_version !== "string"
  ) {
    throw new ApiError("VALIDATION_FAILED");
  }
  return {
    full_name: name,
    phone_e164: normalizePhone(body.phone_e164),
    language: body.language,
    consent: true,
    terms_version: body.terms_version,
    expected_version: body.expected_version,
  };
}

export async function handleResidentRegistration(
  request: Request,
  origin: string | undefined,
  deps: ApiDeps,
  sub: string,
  sessionId: string,
) {
  const { method } = request;
  const verified = await verifiedResidentIdentity(deps.db, sub, sessionId);
  await limitResidentRegistration(deps.db, verified.telegram_id);
  const input = method === "GET"
    ? null
    : parseMutation(method, await readJsonBody(request));
  const key = request.headers.get("idempotency-key");
  if (method === "DELETE" && (!key?.trim() || key.length > 128)) {
    throw new ApiError("VALIDATION_FAILED");
  }
  const terms = deps.residentRegistrationTerms;

  const result = await deps.db.transaction(async (exec) => {
    await lockAudience(exec);
    const identity = await verifiedResidentIdentity(exec, sub, sessionId);
    if (identity.telegram_id !== verified.telegram_id) {
      throw new ApiError("UNAUTHENTICATED");
    }
    const actor = await residentRegistrationActor(
      deps,
      exec,
      identity,
      sub,
      sessionId,
      method,
    );
    const telegramId = identity.telegram_id;
    const row = await primaryRegistration(exec, telegramId, actor);
    if (!input) return statusBody(row, actor, terms);

    const domain = {
      ...deps,
      db: {
        ...deps.db,
        query: exec.query.bind(exec),
        transaction: <T>(fn: (executor: DbExecutor) => Promise<T>) => fn(exec),
      },
    };
    const actions = allowedActions(row, actor);
    if (method === "DELETE") {
      if (!row || !actions.delete) throw new ApiError("INVALID_TRANSITION");
      if (actor && row.person_id) {
        await manageRegistration(domain, actor, String(row.id), {
          operation: "delete",
          expected_version: input.expected_version,
          reason: "Житель подтвердил удаление анкеты в приложении",
        }, key);
      } else {
        await withdrawUnconfirmedRegistration(
          domain,
          telegramId,
          String(row.id),
          Number(input.expected_version),
          "resident_app",
        );
      }
      return null;
    }

    if (!terms) {
      throw new ApiError(
        "INVALID_TRANSITION",
        "Условия обработки данных ещё не опубликованы",
      );
    }
    if (input.terms_version !== terms.version) {
      throw new ApiError(
        "CONCURRENT_MODIFICATION",
        "Условия обработки данных обновились",
      );
    }
    if (method === "POST" ? !actions.submit : !actions.edit) {
      throw new ApiError("INVALID_TRANSITION");
    }
    const acceptedAt = new Date().toISOString();
    const written = await submitRegistration(
      domain,
      actor,
      {
        ...input,
        ...(method === "PATCH" ? { registration_id: row?.id } : {}),
      },
      telegramId,
      { version: terms.version, acceptedAt },
    );
    await deps.audit.append(exec, {
      actorPersonId: actor?.person.id ?? null,
      actorProfileId: actor?.profile.id ?? null,
      emulationSessionId: null,
      emulatedPersonId: null,
      action: "registration.consent",
      entityType: "registration",
      entityId: String(written.id),
      scopeBuildings: [],
      before: null,
      after: {
        terms_version: terms.version,
        consent_at: acceptedAt,
        language: input.language,
      },
      reason: null,
      meta: {
        source: "resident_app",
        ownership_verified: true,
        operation: method === "POST" ? "submit" : "edit",
      },
    });
    return statusBody(
      await primaryRegistration(exec, telegramId, actor),
      actor,
      terms,
    );
  });

  return method === "DELETE"
    ? new Response(null, {
      status: 204,
      headers: { ...corsHeaders(request, origin), "cache-control": "no-store" },
    })
    : jsonResponse(request, origin, method === "POST" ? 201 : 200, result);
}
