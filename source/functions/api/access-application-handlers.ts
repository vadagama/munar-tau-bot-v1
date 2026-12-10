import { createGateDraft, getGateDraft } from "../../core/src/domains/access-applications/gate-drafts.ts";
import { submitGateDraft } from "../../core/src/domains/access-applications/gate-submission.ts";
import { acceptGateApplication } from "../../core/src/domains/access-applications/gate-reaction.ts";
import { createPassDraft, listPassKinds, listPassPremises, listPassRecipients, passKind, submitPassDraft } from "../../core/src/domains/access-applications/pass-applications.ts";
import { configureApplicationAssignment, listApplicationSettings } from "../../core/src/domains/access-applications/application-settings.ts";
import { archiveApplicationVariant, filterVariantPremises, listResidentVariants, loadVariant, saveApplicationVariant } from "../../core/src/domains/access-applications/application-variants.ts";
import { parseGateId } from "../../core/src/domains/access-applications/gate-input.ts";
import { listApplicationPremises, listOwnApplications } from "../../core/src/domains/access-applications/gate-queries.ts";
import { ApiError } from "../../core/src/errors/api.ts";
import { createGateBarrier, listAvailableBarriers, listGateSettings, setGateBarrierActive } from "../../core/src/domains/access-applications/gate-settings.ts";
import { listApplicationFiles, listApplicationMessages, listStaffApplications, requireGateCard } from "../../core/src/domains/access-applications/gate-queries.ts";
import { applicationActions, applicationAssignees, isOpenApplication, performApplicationAction, reassignApplication, type ApplicationAction } from "../../core/src/domains/access-applications/application-actions.ts";
import { canManageGate } from "../../core/src/domains/access-applications/gate-access.ts";
import { databaseValidation } from "../../core/src/domains/registry/validation.ts";
import type { Route, RouteContext } from "./handlers.ts";

const deps = (ctx: RouteContext) => ({ db: ctx.deps.db, audit: ctx.deps.audit });
const key = (ctx: RouteContext) => ctx.request.headers.get("idempotency-key");

export const ACCESS_APPLICATION_ROUTES: Route[] = [
  {
    method: "POST",
    path: "/v1/access-applications/variants",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      status: 201, body: await saveApplicationVariant(deps(ctx), ctx.actor, ctx.body, key(ctx)),
    })),
  },
  {
    method: "PATCH",
    path: "/v1/access-applications/variants/:id",
    action: "access_application.configure",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => ({
      body: await saveApplicationVariant(deps(ctx), ctx.actor, ctx.body, key(ctx), parseGateId(ctx.params.id, "Выберите вид заявки")),
    })),
  },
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
      const kind = ctx.url.searchParams.get("kind") ?? "gate_opening";
      const premisesId = ctx.url.searchParams.get("premises_id");
      const exec = ctx.deps.db;
      const actor = ctx.actor;
      const gate = kind === "gate_opening";
      const variant = await loadVariant(exec, actor, ctx.url.searchParams.get("variant_id"), gate ? "gate_opening" : passKind(kind));
      const barriers = gate ? await listAvailableBarriers(exec, actor, variant) : [];
      const eligible = gate ? await listApplicationPremises(exec, actor) : await listPassPremises(exec, actor, passKind(kind));
      const premises = await filterVariantPremises(exec, variant, eligible);
      const recipients = !gate && premisesId && kind !== "parking_access" && premises.some(item => item.id === premisesId)
        ? await listPassRecipients(exec, actor, premisesId, passKind(kind)) : [];
      const options = await listPassKinds(exec, actor);
      const variants = await listResidentVariants(exec, actor);
      return { body: { kinds: ["gate_opening", ...options], variants, barriers, premises, recipients, self_id: actor.person.id } };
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
      const page = Number(ctx.url.searchParams.get("page") ?? 0);
      const rows = await listStaffApplications(ctx.deps.db, ctx.actor, ctx.url.searchParams.get("archive") === "true",
        Number.isSafeInteger(page) && page > 0 && page <= 2500 ? page * 40 : 0);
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
    path: "/v1/access-applications/:id",
    action: "access_application.use",
    evaluateAs: "effective",
    handler: ctx => databaseValidation(async () => {
      const card = await requireGateCard(ctx.deps.db, ctx.actor, ctx.params.id!);
      const files = await listApplicationFiles(ctx.deps.db, ctx.actor, card.id);
      const messages = await listApplicationMessages(ctx.deps.db, ctx.actor, card.id);
      return { body: { ...card, files, messages, actions: applicationActions(ctx.actor, card),
        can_reassign: isOpenApplication(card.state) && canManageGate(ctx.actor, card.building_id),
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
