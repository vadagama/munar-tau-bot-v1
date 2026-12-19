import { compareBuildingAddresses, sortAddressRows } from "../../core/src/locales/registry.ts";
import { buildingCodeMatches } from "../../core/src/bot/text.ts";
import type { DbExecutor } from "../../core/src/db/client.ts";
import { lockAudience } from "../../core/src/domains/registry/audience-lock.ts";
import type { RegistryDeps } from "../../core/src/domains/registry/service.ts";
import {
  databaseValidation,
  jsonValue,
  PREMISES_KINDS,
  type PremisesKind,
  type Row,
  text,
} from "../../core/src/domains/registry/validation.ts";
import {
  editRegistration,
  submitRegistration,
} from "../../core/src/domains/registrations/service.ts";
import { idempotent } from "../../core/src/domains/requests/service.ts";
import {
  consent,
  expectedVersion,
  personalFields,
  uuid,
} from "./resident-premises-input.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import type { Route, RouteContext } from "./handlers.ts";

export const PREMISES_PATH = "/v1/resident/premises";

export const details =
  "p.id as premises_id,p.kind,p.number,b.code,b.name as building_name";
const applicationDetails =
  `r.id,r.state,r.role,r.version,r.decided_reason,r.updated_at,
  r.state in ('approved','pending_review','need_clarification','rejected')
    and (r.total_due_at is null or r.state='approved') as can_edit,${details}`;
const ownApplication =
  "r.person_id=$1 and r.is_test=$2 and p.is_test=$2 and r.superseded_by is null";

export function residentRoute(
  method: Route["method"],
  path: string,
  handler: Route["handler"],
): Route {
  return {
    method,
    path: PREMISES_PATH + path,
    action: "registration.self",
    evaluateAs: "real",
    handler(ctx) {
      if (ctx.realActor.person.status !== "active") {
        throw new ApiError("FORBIDDEN");
      }
      return handler(ctx);
    },
  };
}

export function ownerParams(ctx: RouteContext) {
  return [ctx.realActor.person.id, ctx.realActor.person.isTest] as const;
}

export function transactionDeps(
  deps: RegistryDeps,
  exec: DbExecutor,
): RegistryDeps {
  return {
    ...deps,
    db: {
      ...deps.db,
      query: exec.query.bind(exec),
      transaction: (fn) => fn(exec),
    },
  };
}

export function residentWrite<T>(
  ctx: RouteContext,
  operation: string,
  input: Record<string, unknown>,
  write: (exec: DbExecutor, domain: RegistryDeps) => Promise<T>,
) {
  return databaseValidation(() =>
    ctx.deps.db.transaction(async (exec) => {
      await lockAudience(exec);
      return await idempotent(
        exec,
        ctx.realActor,
        operation,
        ctx.request.headers.get("idempotency-key"),
        input,
        () => write(exec, transactionDeps(ctx.deps, exec)),
      );
    })
  );
}

const suggested =
  `c.person_id=$1 and c.status='pending' and p.status='active' and p.is_test=$2
  and not exists(select 1 from connection a where a.person_id=c.person_id and a.premises_id=p.id and a.status='active')
  and not exists(select 1 from registration r where r.person_id=c.person_id and r.premises_id=p.id
    and r.is_test=$2 and r.superseded_by is null and r.state in ('pending_review','need_clarification','disputed'))`;

async function application(exec: DbExecutor, ctx: RouteContext, id: string) {
  const [row] = await exec.query<Row>(
    `select ${applicationDetails},r.draft
       from registration r join premises p on p.id=r.premises_id join building b on b.id=p.building_id
      where ${ownApplication} and r.id=$3 and r.state<>'withdrawn'`,
    [...ownerParams(ctx), id],
  );
  if (!row) throw new ApiError("NOT_FOUND");
  const { draft, ...publicFields } = row;
  const data = jsonValue<Row>(draft);
  return {
    ...publicFields,
    full_name: data.full_name,
    phone_e164: data.phone_e164,
    language: data.language,
  };
}

async function resolvePremises(exec: DbExecutor, ctx: RouteContext, body: Row) {
  if (body.suggestion_id !== undefined) {
    const [row] = await exec.query<Row>(
      `select p.id,c.role from connection c join premises p on p.id=c.premises_id
        where ${suggested} and c.id=$3`,
      [...ownerParams(ctx), uuid(body.suggestion_id)],
    );
    if (!row) throw new ApiError("NOT_FOUND", "Подсказка больше не доступна");
    return row;
  }
  if (!PREMISES_KINDS.includes(body.kind as PremisesKind)) {
    throw new ApiError("VALIDATION_FAILED");
  }
  const [row] = await exec.query<Row>(
    `select id from premises where building_id=$1 and kind=$2 and number=$3 and status='active' and is_test=$4`,
    [
      uuid(body.building_id),
      body.kind,
      text(body, "number"),
      ctx.realActor.person.isTest,
    ],
  );
  if (!row) {
    throw new ApiError("NOT_FOUND", "Проверьте дом, тип и номер помещения");
  }
  return { id: row.id, role: body.role };
}

export const RESIDENT_PREMISES_ROUTES: Route[] = [
  residentRoute("GET", "", async (ctx) => {
    const params = ownerParams(ctx);
    const premises = await ctx.deps.db.query(
      `select c.id,c.role,${details}
         from connection c join premises p on p.id=c.premises_id join building b on b.id=p.building_id
        where c.person_id=$1 and p.is_test=$2 and p.status='active' and c.status='active'
        order by b.code,p.kind,p.number,c.id`,
      params,
    );
    const applications = await ctx.deps.db.query(
      `select ${applicationDetails}
         from registration r join premises p on p.id=r.premises_id join building b on b.id=p.building_id
        where ${ownApplication} and r.state<>'withdrawn'
        order by r.updated_at desc,r.id`,
      params,
    );
    return { body: { premises: sortAddressRows(premises, "code", "kind", "number"), applications } };
  }),
  residentRoute("GET", "/numbers", async (ctx) => {
    const building = uuid(ctx.url.searchParams.get("building_id"));
    const kind = ctx.url.searchParams.get("kind");
    if (!kind || !(PREMISES_KINDS as readonly string[]).includes(kind)) throw new ApiError("VALIDATION_FAILED");
    const [personId, isTest] = ownerParams(ctx);
    const items = await ctx.deps.db.query<{ number: string }>(
      `select distinct p.number from premises p
        where p.building_id=$1 and p.kind=$2 and p.is_test=$3 and p.status='active'
          and not exists (select 1 from connection c where c.premises_id=p.id and c.person_id=$4 and c.status='active')
        order by p.number`,
      [building, kind, isTest, personId],
    );
    return { body: { items: items.map(({ number }) => number).sort(compareBuildingAddresses) } };
  }),
  residentRoute("GET", "/options", async (ctx) => {
    const params = ownerParams(ctx);
    const [suggestions, buildingRows] = await Promise.all([
      ctx.deps.db.query(
        `select distinct on (p.id) c.id,c.role,${details}
           from connection c join premises p on p.id=c.premises_id join building b on b.id=p.building_id
          where ${suggested} order by p.id,c.created_at,c.id`,
        params,
      ),
      ctx.deps.db.query<{ id: string; code: string; construction_phase: number | null }>(
        `select b.id,b.code,b.name,b.construction_phase from building b
          where exists(select 1 from premises p where p.building_id=b.id and p.is_test=$1 and p.status='active')
          order by b.construction_phase nulls last,b.code,b.id`,
        [params[1]],
      ),
    ]);
    const buildings = sortAddressRows(buildingRows, "construction_phase", "code");
    const search = ctx.url.searchParams.get("building")?.trim() ?? "";
    if (search.length > 100) throw new ApiError("VALIDATION_FAILED");
    const matches = search
      ? buildings.filter((b) => buildingCodeMatches(b.code, search)).map((b) =>
        b.id
      )
      : [];
    return {
      body: {
        buildings,
        matches,
        suggestions: sortAddressRows(suggestions, "code", "kind", "number"),
        terms: ctx.deps.residentRegistrationTerms ?? null,
      },
    };
  }),
  residentRoute("POST", "/applications", async (ctx) => {
    const written = await residentWrite(
      ctx,
      "resident.premises.apply",
      ctx.body,
      async (exec, domain) => {
        const agreement = consent(ctx.deps, ctx.body);
        const room = await resolvePremises(exec, ctx, ctx.body);
        const actor = ctx.realActor;
        const person = await ctx.deps.admin.getPerson(exec, actor.person.id);
        const profile = await ctx.deps.admin.getProfile(exec, actor.profile.id);
        if (!person?.phoneE164) {
          throw new ApiError(
            "INVALID_TRANSITION",
            "Заполните телефон в профиле",
          );
        }
        const row = await submitRegistration(
          domain,
          actor,
          {
            premises_id: room.id,
            role: room.role,
            full_name: person.fullName,
            phone_e164: person.phoneE164,
            language: actor.profile.language,
            consent: true,
          },
          profile?.telegramUserId == null
            ? undefined
            : String(profile.telegramUserId),
          agreement,
        );
        return { id: row.id };
      },
    );
    return {
      status: 201,
      body: await application(ctx.deps.db, ctx, String(written.id)),
    };
  }),
  residentRoute("GET", "/applications/:id", async (ctx) => ({
    body: await application(ctx.deps.db, ctx, uuid(ctx.params.id)),
  })),
  residentRoute("PATCH", "/applications/:id", async (ctx) => {
    const id = uuid(ctx.params.id);
    const input = {
      ...personalFields(ctx.body),
      expected_version: expectedVersion(ctx.body.expected_version),
    };
    await databaseValidation(() =>
      ctx.deps.db.transaction(async (exec) => {
        await lockAudience(exec);
        await application(exec, ctx, id);
        await editRegistration(
          transactionDeps(ctx.deps, exec),
          ctx.realActor,
          id,
          input,
          consent(ctx.deps, ctx.body),
        );
      })
    );
    return { body: await application(ctx.deps.db, ctx, id) };
  }),
];
