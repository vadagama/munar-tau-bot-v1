import { residentMiniAppInviteLink } from "../../core/src/bot/text.ts";
import { issueInvitation, withdrawInvitation } from "./resident-accesses.ts";
import { sortAddressRows } from "../../core/src/locales/registry.ts";
import { changeConstructionPhase, listConstructionPhases } from "../../core/src/domains/registry/construction-phases.ts";
import { manageRegistration } from "../../core/src/domains/registrations/management.ts";
import {ruleContract} from "../../core/src/domains/timing/contracts.ts";
import type { Route, RouteContext } from "./handlers.ts";
import {
  listRegistry,
  listStaff,
  mutateRegistry,
  deleteRegistry,
  recordAudit,
  type RegistryEntity,
} from "../../core/src/domains/registry/service.ts";
import {
  uploadImport,
  inspectImport,
  commitImport,
  type ImportIssue,
} from "../../core/src/domains/registry/import.ts";
import {
  decodeWorkbook,
  encodeWorkbook,
  toBase64,
  fromBase64,
  type ImportPayload,
} from "../../core/src/domains/registry/workbook.ts";
import { registryScope } from "../../core/src/domains/registry/access.ts";
import {
  recoverTelegram,
  submitRegistration,
  listRegistrations,
  editRegistration,
  reviewRegistration,
  createInvite,
  acceptInvite,
} from "../../core/src/domains/registrations/service.ts";
import { registrationJournal } from "../../core/src/domains/registrations/journal.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import {
  databaseValidation,
  jsonValue,
  type Row,
  text,
} from "../../core/src/domains/registry/validation.ts";
import { changeRule } from "../../core/src/domains/timing/rules.ts";
const deps = (ctx: RouteContext) => ({
  db: ctx.deps.db,
  audit: ctx.deps.audit,
});
const file = (bytes: Uint8Array, name: string) => ({
  body: {
    filename: name,
    content_type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    data_base64: toBase64(bytes),
  },
});

function exportRegistry(ctx: RouteContext) {
  registryScope(ctx.actor, true);
  const exportActor = {
    ...ctx.actor,
    assignments: ctx.actor.assignments.filter(
      (a) =>
        a.role === "chairman" ||
        (a.role === "administrator" && a.registryExportRights),
    ),
  };
  return ctx.deps.db.transaction(async (exec) => {
    const d = {
      db: { ...ctx.deps.db, query: exec.query.bind(exec) },
      audit: ctx.deps.audit,
    };
    const buildings = await listRegistry(d, exportActor, "buildings");
    const premises = await listRegistry(d, exportActor, "premises");
    const persons = await listRegistry(d, exportActor, "persons");
    const connections = await listRegistry(d, exportActor, "connections");
    const payload: ImportPayload = {
      buildings: buildings.map((r) => ({
        ...r,
        key: r.id,
      })),
      premises: premises.map((r) => ({
        ...r,
        key: r.id,
        building_key: r.building_id,
      })),
      persons: persons.map((r) => ({ ...r, key: r.id })),
      connections: connections.map((r) => ({
        ...r,
        key: r.id,
        person_key: r.person_id,
        premises_key: r.premises_id,
      })),
    };
    const bytes = await encodeWorkbook(payload);
    await recordAudit(
      deps(ctx),
      exec,
      ctx.actor,
      "registry.export",
      "registry",
      crypto.randomUUID(),
      buildings.map((b) => String(b.id)),
      null,
      { persons: persons.length, premises: premises.length },
    );
    return file(bytes, "registry.xlsx");
  });
}
const routes: Route[] = [{
  method: "GET",
  path: "/v1/registry/staff",
  action: "registry.read",
  evaluateAs: "effective",
  handler: async (ctx) => ({ body: { items: await listStaff(deps(ctx), ctx.actor) } }),
}];
routes.push(
  {
    method: "GET",
    path: "/v1/registry/building-options",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async ctx => ({ body: { items: await ctx.deps.db.query(
      "select id,name,code,construction_phase from building_with_address where ($1::uuid[] is null or id=any($1::uuid[])) order by code",
      [registryScope(ctx.actor)],
    ).then(rows => sortAddressRows(rows, "code")) } }),
  },
  {
    method: "GET",
    path: "/v1/registry/phases",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async ctx => ({ body: await listConstructionPhases(deps(ctx), ctx.actor) }),
  },
  {
    method: "PATCH",
    path: "/v1/registry/phases/:id",
    action: "registry.write",
    evaluateAs: "effective",
    handler: async ctx => ({
      body: await changeConstructionPhase(deps(ctx), ctx.actor, ctx.params.id!, { kind: "rename", name: ctx.body.name }),
    }),
  },
  {
    method: "DELETE",
    path: "/v1/registry/phases/:id",
    action: "registry.write",
    evaluateAs: "effective",
    handler: async ctx => ({
      body: await changeConstructionPhase(deps(ctx), ctx.actor, ctx.params.id!, { kind: "delete" }),
    }),
  },
);
for (const entity of [
  "buildings",
  "persons",
  "premises",
  "connections",
] as RegistryEntity[]) {
  routes.push({
    method: "GET",
    path: `/v1/registry/${entity}`,
    action: "registry.read",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: { items: await listRegistry(deps(ctx), ctx.actor, entity) },
    }),
  });
  routes.push({
    method: "POST",
    path: `/v1/registry/${entity}`,
    action: "registry.write",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      status: 201,
      body: await mutateRegistry(deps(ctx), ctx.actor, entity, ctx.body),
    }),
  });
  routes.push({
    method: "PATCH",
    path: `/v1/registry/${entity}/:id`,
    action: "registry.write",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await mutateRegistry(
        deps(ctx),
        ctx.actor,
        entity,
        ctx.body,
        ctx.params.id,
      ),
    }),
  });
}
// Жёсткое удаление (каскад по связям/приглашениям/анкетам; обращения
// отвязываются): здание — только председатель, помещение — по области.
routes.push(
  {
    method: "DELETE",
    path: "/v1/registry/buildings/:id",
    action: "registry.write",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await deleteRegistry(deps(ctx), ctx.actor, "buildings", ctx.params.id!),
    }),
  },
  {
    method: "DELETE",
    path: "/v1/registry/premises/:id",
    action: "registry.write",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await deleteRegistry(deps(ctx), ctx.actor, "premises", ctx.params.id!),
    }),
  },
);
routes.push(
  {
    method: "GET",
    path: "/v1/registry/notification-failures",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async (ctx) => {
      const scope = registryScope(ctx.actor);
      const items = await ctx.deps.db.query<Row>(
        `select distinct on(n.id) n.id,n.last_error,n.attempts,n.created_at,r.id as registration_id
      from notification n join registration r on r.telegram_user_id=n.telegram_user_id join premises p on p.id=r.premises_id
      where n.state='failed' and r.is_test=$2 and ($1::uuid[] is null or p.building_id=any($1::uuid[])) order by n.id,r.created_at desc`,
        [scope, ctx.actor.person.isTest],
      );
      return { body: { items } };
    },
  },
  {
    method: "POST",
    path: "/v1/registry/invites",
    action: "registry.write",
    evaluateAs: "real",
    handler: ctx => issueInvitation(ctx, "cabinet"),
  },
  {
    method: "POST",
    path: "/v1/registry/invites/:id/revoke",
    action: "registry.write",
    evaluateAs: "real",
    handler: ctx => withdrawInvitation(ctx, "cabinet"),
  },
  {
    method: "GET",
    path: "/v1/registrations/invites",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async (ctx) => {
      const scope = registryScope(ctx.actor);
      const items = await ctx.deps.db.query<Row>(
        // ADR-020: приглашение без помещения — LEFT JOIN; они видны всем
        // сотрудникам с доступом к реестру, дом по приглашению не определяется.
        `select i.id,i.created_at,i.expires_at,
          case when i.status='active' and i.expires_at<=now() then 'expired' else i.status end as status,
          case when i.source='cabinet' and i.created_by=$3 and i.status='active' and i.expires_at>now() then i.token end as own_token,
          i.role,p.kind,p.number,b.code as building_code,b.name as building_name,
          n.full_name as created_by_name,
          (select pr.telegram_username from profile pr where pr.person_id=i.created_by and pr.archived_at is null order by pr.id desc limit 1) as created_by_telegram
        from invite i left join premises p on p.id=i.premises_id left join building_with_address b on b.id=p.building_id join person n on n.id=i.created_by where n.is_test=$2 and ($1::uuid[] is null or p.building_id is null or p.building_id=any($1::uuid[])) order by i.created_at desc`,
        [scope, ctx.actor.person.isTest, ctx.realActor.person.id],
      );
      return { body: { items: items.map(({ own_token, ...item }) => ({
        ...item,
        link: own_token ? residentMiniAppInviteLink(String(own_token), ctx.deps.residentBotUsername) : null,
      })) } };
    },
  },
  {
    method: "POST",
    path: "/v1/registry/persons/:id/telegram-recovery",
    action: "registry.telegram.recovery",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await recoverTelegram(
        deps(ctx),
        ctx.actor,
        ctx.params.id!,
        ctx.body,
      ),
    }),
  },
  {
    method: "GET",
    path: "/v1/registry/template",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async () => file(await encodeWorkbook(), "registry-template.xlsx"),
  },
  {
    method: "POST",
    path: "/v1/registry/imports",
    action: "registry.write",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      status: 202,
      body: await uploadImport(
        deps(ctx),
        ctx.actor,
        await decodeWorkbook(fromBase64(ctx.body.data_base64)),
      ),
    }),
  },
  {
    method: "GET",
    path: "/v1/registry/imports/:id",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await inspectImport(deps(ctx), ctx.actor, ctx.params.id!),
    }),
  },
  {
    method: "GET",
    path: "/v1/registry/imports/:id/template-errors",
    action: "registry.read",
    evaluateAs: "effective",
    handler: async (ctx) => {
      const batch = await inspectImport(deps(ctx), ctx.actor, ctx.params.id!);
      const [stored] = await ctx.deps.db.query<Row>(
        "select payload from import_batch where id=$1",
        [batch.id],
      );
      return file(
        await encodeWorkbook(
          jsonValue<ImportPayload>(stored!.payload),
          batch.errors as ImportIssue[],
        ),
        "registry-errors.xlsx",
      );
    },
  },
  {
    method: "POST",
    path: "/v1/registry/imports/:id/commit",
    action: "registry.write",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await commitImport(deps(ctx), ctx.actor, ctx.params.id!),
    }),
  },
  {
    method: "POST",
    path: "/v1/registry/export",
    action: "registry.export",
    evaluateAs: "effective",
    handler: exportRegistry,
  },
  {
    method: "GET",
    path: "/v1/registrations",
    action: "registration.review",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: { items: await listRegistrations(deps(ctx), ctx.actor) },
    }),
  },
  {
    // Журнал регистраций человека (REG-02a): история статусов и все анкеты,
    // включая привязки. Право — то же, что у списка анкет.
    method: "GET",
    path: "/v1/registrations/journal",
    action: "registration.review",
    evaluateAs: "effective",
    handler: async (ctx) => {
      const personId = ctx.url.searchParams.get("person_id") ?? "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(personId))
        throw new ApiError("VALIDATION_FAILED", "Параметр person_id обязателен (uuid)");
      return { body: await registrationJournal(deps(ctx), ctx.actor, personId) };
    },
  },
  {
    method: "POST",
    path: "/v1/registrations",
    action: "registration.self",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      status: 201,
      body: await submitRegistration(deps(ctx), ctx.actor, ctx.body),
    }),
  },
  {
    method: "POST",
    path: "/v1/registrations/:id/manage",
    action: "registration.manage",
    evaluateAs: "effective",
    handler: async ctx => ({ body: await manageRegistration(deps(ctx), ctx.actor, ctx.params.id!, ctx.body, ctx.request.headers.get("Idempotency-Key")) }),
  },
  {
    method: "PATCH",
    path: "/v1/registrations/:id",
    action: "registration.self",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await editRegistration(
        deps(ctx),
        ctx.actor,
        ctx.params.id!,
        ctx.body,
      ),
    }),
  },
  {
    method: "POST",
    path: "/v1/registrations/invites",
    action: "registration.self",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      status: 201,
      body: await createInvite(deps(ctx), ctx.actor),
    }),
  },
  {
    method: "POST",
    path: "/v1/registrations/invites/:token/accept",
    action: "registration.self",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await acceptInvite(deps(ctx), ctx.actor, ctx.params.token!),
    }),
  },
  {
    method: "POST",
    path: "/v1/registrations/tenant-approval",
    action: "registration.self",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await reviewRegistration(
        deps(ctx),
        ctx.actor,
        text(ctx.body, "registration_id"),
        ctx.body.approve === false ? "reject" : "approve",
        ctx.body,
        true,
      ),
    }),
  },
);
for (const decision of ["approve", "reject", "clarify", "dispute"] as const)
  routes.push({
    method: "POST",
    path: `/v1/registrations/:id/${decision}`,
    action:
      decision === "dispute" ? "registration.self" : "registration.review",
    evaluateAs: "effective",
    handler: async (ctx) => ({
      body: await reviewRegistration(
        deps(ctx),
        ctx.actor,
        ctx.params.id!,
        decision,
        ctx.body,
        decision === "dispute" &&
          !ctx.actor.assignments.some((a) =>
            ["chairman", "administrator", "deputy"].includes(a.role),
          ),
      ),
    }),
  });
routes.push({
  method: "GET",
  path: "/v1/registry/time-rules",
  action: "registry.rules.read",
  evaluateAs: "effective",
  handler: async (ctx) => ({
    body: {
      items: (await ctx.deps.db.query<{key:string;params:unknown}>(
        "select r.id as rule_id,r.key,r.kind,r.legal_source,r.legal_revision,r.legal_effective_from,r.legal_scope,r.legal_limits,v.*,p.full_name as created_by_name from time_rule r left join time_rule_version v on v.rule_id=r.id left join person p on p.id=v.created_by where r.key not in ('document_prepare','document_after_acceptance') order by r.key,v.version desc",
      )).map(r=>({...r,contract:ruleContract(r.key,r.params),contract_legacy:!r.params || !jsonValue<{contract?:unknown}>(r.params).contract})),
    },
  }),
});
routes.push({
  method: "POST",
  path: "/v1/registry/time-rules/:key",
  action: "registry.rules.edit",
  evaluateAs: "effective",
  handler: async (ctx) => ({ status: 201, body: await changeRule(deps(ctx),ctx.actor,ctx.params.key!,ctx.body.params,text(ctx.body,"reason")!) }),
});
export const REGISTRY_ROUTES: readonly Route[] = routes.map((route) => ({
  ...route,
  handler: (ctx) => databaseValidation(() => route.handler(ctx)),
}));
