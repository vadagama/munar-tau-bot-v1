import { createGateDraft, getGateDraft } from "../../core/src/domains/access-applications/gate-drafts.ts";
import { submitGateDraft } from "../../core/src/domains/access-applications/gate-submission.ts";
import { acceptGateApplication } from "../../core/src/domains/access-applications/gate-reaction.ts";
import { createPassDraft, listPassBuildings, listPassPremises, listPassRecipients, passKind, submitPassDraft } from "../../core/src/domains/access-applications/pass-applications.ts";
import { configureApplicationAssignment, listApplicationSettings } from "../../core/src/domains/access-applications/application-settings.ts";
import { archiveApplicationVariant, filterVariantPremises, listResidentVariants, loadVariant } from "../../core/src/domains/access-applications/application-variants.ts";
import { parseGateDateTime, parseGateId } from "../../core/src/domains/access-applications/gate-input.ts";
import { listApplicationPremises, listAssignedApplicationKinds, listOwnApplications } from "../../core/src/domains/access-applications/gate-queries.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { createGateBarrier, listAvailableBarriers, listGateSettings, setGateBarrierActive, updateGateBarrierDetails } from "../../core/src/domains/access-applications/gate-settings.ts";
import { listApplicationFiles, listApplicationMessages, listStaffApplicationBuildings, listStaffApplications, requireGateCard } from "../../core/src/domains/access-applications/gate-queries.ts";
import { applicationActions, applicationAssignees, isOpenApplication, performApplicationAction, reassignApplication, type ApplicationAction } from "../../core/src/domains/access-applications/application-actions.ts";
import { canManageGate } from "../../core/src/domains/access-applications/gate-access.ts";
import { databaseValidation } from "../../core/src/domains/registry/validation.ts";
import type { Route, RouteContext } from "./handlers.ts";

const deps = (ctx: RouteContext) => ({ db: ctx.deps.db, audit: ctx.deps.audit });
const key = (ctx: RouteContext) => ctx.request.headers.get("idempotency-key");

function applicationFilterDate(value: string | null) {
  if (!value) return undefined;
  parseGateDateTime(value + "T00:00:00Z", "Укажите корректную дату регистрации");
  return value;
}

export const ACCESS_APPLICATION_ROUTES: Route[] = [
  {
    method: "DELETE",
    path: "/v1/access-applications/variants/:id",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await archiveApplicationVariant(deps(ctx), ctx.actor, parseGateId(ctx.params.id, "Выберите вид заявки")),
    })),
  },
  {
    method: "GET",
    path: "/v1/access-applications/assignment",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: async ctx => ({ body: await listApplicationSettings(deps(ctx), ctx.actor) }),
  },
  {
    method: "PUT",
    path: "/v1/access-applications/assignment",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await configureApplicationAssignment(deps(ctx), ctx.actor, ctx.body),
    })),
  },
  {
    method: "GET",
    path: "/v1/resident/access-applications",
    action: "access_application.use",
    evaluateAs: "effective",
    async handler(ctx) {
      const offset = Number(ctx.url.searchParams.get("offset") ?? 0);
      const rows = await listOwnApplications(ctx.deps.db, ctx.actor,
        Number.isSafeInteger(offset) && offset > 0 && offset <= 100000 ? offset : 0,
        ctx.url.searchParams.get("archive") === "true");
      return { body: { items: rows.slice(0, 8), has_more: rows.length > 8 } };
    },
  },
  {
    method: "GET",
    path: "/v1/resident/access-applications/context",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const requested = ctx.url.searchParams.get("kind") ?? "gate_opening";
      const kind = requested === "gate_opening" ? requested : passKind(requested);
      const premisesId = ctx.url.searchParams.get("premises_id");
      const buildingId = ctx.url.searchParams.get("target_building_id");
      const exec = ctx.deps.db;
      const actor = ctx.actor;
      const variant = await loadVariant(exec, actor, ctx.url.searchParams.get("variant_id"), kind);
      const gate = kind === "gate_opening";
      const usesBuilding = kind === "cleaning" || kind === "entrance_pass" && !variant;
      const barriers = gate || kind === "permanent_vehicle" && !variant
        ? await listAvailableBarriers(exec, actor, variant) : [];
      const eligible = gate ? await listApplicationPremises(exec, actor)
        : kind === "cleaning" ? [] : await listPassPremises(exec, actor, kind);
      const premises = await filterVariantPremises(exec, variant, eligible);
      const buildings = usesBuilding && (kind === "entrance_pass" || kind === "cleaning")
        ? await listPassBuildings(exec, actor, kind) : [];
      const recipients = gate || kind === "cleaning" ? []
        : usesBuilding && buildingId && buildings.some(item => item.id === buildingId)
          ? await listPassRecipients(exec, actor, buildingId, kind, true)
          : premisesId && premises.some(item => item.id === premisesId)
            ? await listPassRecipients(exec, actor, premisesId, kind) : [];
      const configuredKinds = await listAssignedApplicationKinds(exec, actor);
      const variants = await listResidentVariants(exec, actor);
      const names = await exec.query<{ kind: string; name: string }>(
        "select kind,name from access_application_kind_settings where name is not null",
      );
      return { body: { kinds: configuredKinds, names: Object.fromEntries(names.map(({ kind, name }) => [kind, name])),
        variants, barriers, premises, buildings, recipients, self_id: actor.person.id } };

    }),
  },
  {
    method: "GET",
    path: "/v1/resident/access-applications/barriers",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: async ctx => ({ body: { items: await listAvailableBarriers(ctx.deps.db, ctx.actor) } }),
  },
  {
    method: "GET",
    path: "/v1/resident/access-applications/:id",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const app = await requireGateCard(ctx.deps.db, ctx.actor, ctx.params.id!);
      if (app.author_person_id !== ctx.actor.person.id) throw new ApiError("NOT_FOUND");
      return { body: { ...app, actions: applicationActions(ctx.actor, app),
        files: await listApplicationFiles(ctx.deps.db, ctx.actor, app.id),
        messages: await listApplicationMessages(ctx.deps.db, ctx.actor, app.id) } };
    }),
  },
  {
    method: "PATCH",
    path: "/v1/resident/access-applications/:id",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const app = await requireGateCard(ctx.deps.db, ctx.actor, ctx.params.id!);
      if (app.author_person_id !== ctx.actor.person.id) throw new ApiError("NOT_FOUND");
      const save = app.kind === "gate_opening" ? createGateDraft : createPassDraft;
      return { body: await save(deps(ctx), ctx.actor, { ...ctx.body, kind: app.kind, variant_id: app.variant_id }, key(ctx), {
        id: app.id, version: ctx.body.expected_version,
      }) };
    }),
  },
  {
    method: "POST",
    path: "/v1/resident/access-applications/:id/actions",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const app = await requireGateCard(ctx.deps.db, ctx.actor, ctx.params.id!);
      if (app.author_person_id !== ctx.actor.person.id) throw new ApiError("NOT_FOUND");
      return { body: await performApplicationAction(deps(ctx), ctx.actor, app.id,
        ctx.body.action as ApplicationAction, ctx.body.expected_version, ctx.body.text, key(ctx)) };
    }),
  },
  {
    method: "POST",
    path: "/v1/resident/access-applications/drafts",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      status: 201, body: await (ctx.body.kind === "gate_opening" ? createGateDraft : createPassDraft)(
        deps(ctx), ctx.actor, ctx.body, key(ctx)),
    })),
  },
  {
    method: "POST",
    path: "/v1/resident/access-applications/:id/submit",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const app = await requireGateCard(ctx.deps.db, ctx.actor, ctx.params.id!);
      if (app.author_person_id !== ctx.actor.person.id) throw new ApiError("NOT_FOUND");
      const submit = app.kind === "gate_opening" ? submitGateDraft : submitPassDraft;
      return { body: await submit(deps(ctx), ctx.actor, app.id, ctx.body.expected_version, key(ctx)) };
    }),
  },
  {
    method: "GET",
    path: "/v1/access-applications",
    action: "access_application.use",
    evaluateAs: "effective",
    async handler(ctx) {
      const query = ctx.url.searchParams;
      const page = Number(query.get("page") ?? 0);
      const building = query.get("building_id");
      const from = applicationFilterDate(query.get("from"));
      const to = applicationFilterDate(query.get("to"));
      if (from && to && from > to) throw new ApiError("VALIDATION_FAILED", "Дата начала периода позже даты окончания");
      const hour = query.get("hour");
      if (hour !== null && !["0", "6", "12", "18"].includes(hour)) throw new ApiError("VALIDATION_FAILED", "Некорректный интервал регистрации");
      const rows = await listStaffApplications(ctx.deps.db, ctx.actor, query.get("archive") === "all" ? null : query.get("archive") === "true",
        Number.isSafeInteger(page) && page > 0 && page <= 2500 ? page * 40 : 0, {
          search: query.get("search")?.trim().slice(0, 300) || undefined,
          buildingId: building ? parseGateId(building, "Выберите здание") : undefined,
          state: query.get("state") || undefined,
          from, to, hour: hour === null ? undefined : Number(hour),
        });
      return { body: { items: rows.slice(0, 40), has_more: rows.length > 40 } };
    },
  },
  {
    method: "GET",
    path: "/v1/access-applications/barriers",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: async ctx => ({ body: await listGateSettings(deps(ctx), ctx.actor) }),
  },
  {
    method: "GET",
    path: "/v1/access-applications/building-options",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: async ctx => ({ body: { items: await listStaffApplicationBuildings(ctx.deps.db, ctx.actor) } }),
  },
  {
    method: "GET",
    path: "/v1/access-applications/:id",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const card = await requireGateCard(ctx.deps.db, ctx.actor, ctx.params.id!);
      const files = await listApplicationFiles(ctx.deps.db, ctx.actor, card.id);
      const messages = await listApplicationMessages(ctx.deps.db, ctx.actor, card.id);
      return { body: { ...card, files, messages, actions: applicationActions(ctx.actor, card),
        can_reassign: isOpenApplication(card.state) && canManageGate(ctx.actor, card.building_id, card.kind === "gate_opening"),
        can_accept: card.state === "new" && card.assigned_person_id === ctx.actor.person.id } };
    }),
  },
  {
    method: "GET",
    path: "/v1/access-applications/:id/assignees",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: { items: await applicationAssignees(deps(ctx), ctx.actor, ctx.params.id!) },
    })),
  },
  {
    method: "POST",
    path: "/v1/access-applications/:id/reassign",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await reassignApplication(deps(ctx), ctx.actor, ctx.params.id!, ctx.body.expected_version,
        ctx.body.person_id, ctx.body.reason, key(ctx)),
    })),
  },
  {
    method: "POST",
    path: "/v1/access-applications/:id/actions",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await performApplicationAction(deps(ctx), ctx.actor, ctx.params.id!,
        ctx.body.action as ApplicationAction, ctx.body.expected_version, ctx.body.text, key(ctx),
        { gate_outcome: ctx.body.gate_outcome, gate_opened_at: ctx.body.gate_opened_at }),
    })),
  },
  {
    method: "POST",
    path: "/v1/access-applications/:id/accept",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await acceptGateApplication(deps(ctx), ctx.actor, ctx.params.id!, ctx.body.expected_version),
    })),
  },
  {
    method: "POST",
    path: "/v1/access-applications/barriers",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      status: 201, body: await createGateBarrier(deps(ctx), ctx.actor, ctx.body, key(ctx)),
    })),
  },
  {
    method: "PUT",
    path: "/v1/access-applications/barriers/:id/details",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await updateGateBarrierDetails(deps(ctx), ctx.actor, parseGateId(ctx.params.id, "Выберите ограждение"), ctx.body),
    })),
  },
  {
    method: "PATCH",
    path: "/v1/access-applications/barriers/:id",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await setGateBarrierActive(deps(ctx), ctx.actor, ctx.params.id!, ctx.body.active),
    })),
  },
  {
    method: "POST",
    path: "/v1/resident/access-applications/gate-drafts/:id/submit",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await submitGateDraft(
        deps(ctx),
        ctx.actor,
        ctx.params.id!,
        ctx.body.expected_version,
        key(ctx),
      ),
    })),
  },
  {
    method: "POST",
    path: "/v1/resident/access-applications/gate-drafts",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      status: 201,
      body: await createGateDraft(
        deps(ctx),
        ctx.actor,
        ctx.body,
        key(ctx),
      ),
    })),
  },
  {
    method: "GET",
    path: "/v1/resident/access-applications/gate-drafts/:id",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await getGateDraft(ctx.deps.db, ctx.actor, ctx.params.id!),
    })),
  },
];
