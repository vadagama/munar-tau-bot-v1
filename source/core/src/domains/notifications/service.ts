import { fmtDate } from "../../bot/text.ts";
import { publicationButton } from "../../bot/publication-button.ts";
import { initiativeNoticeAllowed,moderationNoticeAllowed } from "../initiatives/notices.ts";
import { pollNoticeAllowed, type PollNoticeEvent } from "../polls/notices.ts";
import { pollRow } from "../polls/access.ts";
import { pollOptionRows } from "../../bot/poll-keyboard.ts";
import { messageButton } from "../../templates/message.ts";
import { getTemplate } from "../../templates/catalog/index.ts";
import { btn, inlineMarkup } from "../../bot/keyboard.ts";
import { type NoticeText, renderNotice } from "../../templates/notice.ts";
import { loadTemplateStore } from "../../templates/store.ts";
import { financialOwnerBuildings, publicFinancialHeads } from "../publications/financial-access.ts";
import { financialScope } from "../publications/financial-rules.ts";
import { financialNoticeAllowed } from "../publications/financial-notices.ts";
import { requireIncident } from "../incidents/access.ts";
import { audienceMember, type AudienceScope } from "../incidents/audience.ts";
import { requireTask } from "../tasks/access.ts";
import { entryMarkup, notificationParts } from "./text.ts";
import { enqueuePublicationFiles } from "./publication-files.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { Actor } from "../../pdp/types.ts";
import { can } from "../../pdp/evaluate.ts";
import { ApiError } from "../../errors/api.ts";
import { jsonValue } from "../registry/validation.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { SqlAdminRepo } from "../admin/repo.ts";
import { buildActorForProfile } from "../admin/actor-service.ts";
import { requireRequest } from "../requests/access.ts";
import { requireDocument } from "../documents/access.ts";
import { deliveryMode, type EventType, type PreferenceMode } from "./policy.ts";
import { gateNoticeAllowed } from "../access-applications/gate-access.ts";
import type { BotKind } from "../../bot/bots.ts";

export interface NoticeOptions {
  accessApplicationId?: string;
  accessApplicationManager?: boolean;
  initiativeId?: string;
  initiativeReview?: boolean;
  moderationActionId?: string;
  pollId?: string;
  pollEvent?: PollNoticeEvent;
  financialVersionId?: string;
  financialObligationId?: string;
  documentId?: string;
  scope?: AudienceScope[];
  incidentId?: string;
  signalId?: string;
  publicationId?: string;
  publicationAttachmentId?: string;
  type?: EventType;
  requestId?: string;
  messageId?: string;
  miniAppRequestAction?: boolean;
  miniAppAddPremises?: boolean;
  taskId?: string;
  registrationAccess?: { premisesId: string | null; role: string };
  audience?: "personal" | "resident" | "staff" | "publication";
  /** Канал-бот доставки (ADR-009): по умолчанию — бот жителей. */
  bot?: BotKind;
  important?: boolean;
  buildingIds?: string[];
  isTest?: boolean;
}
export type Notice =
  & NoticeOptions
  & {
    personId: string;
    key: string;
  }
  & (
    | { text: NoticeText; template?: never; vars?: never }
    | { template: string; vars: Record<string, unknown>; text?: never }
  );

/** Вызывается в бизнес-транзакции; сеть выполняется только диспетчером. */
export async function enqueueNotice(exec: DbExecutor, notice: Notice) {
  await exec.query(
    "insert into outbox(event_type,payload,dedup_key) values ('notification.requested',$1::text::jsonb || jsonb_build_object('isTest',coalesce(($1::text::jsonb->>'isTest')::boolean,(select is_test from person where id=$3))),$2) on conflict(dedup_key) where dedup_key is not null do nothing",
    [
      JSON.stringify(noticePayload(notice)),
      notice.key,
      notice.personId,
    ],
  );
}
function noticePayload(notice:Notice) {
  return notice.text && typeof notice.text==="object" && "template" in notice.text
    ? {...notice,...notice.text,text:undefined}:notice;
}
/** Общая атомарная постановка небольшого списка: один SQL roundtrip на всех
 * участников события, а не отдельный запрос на каждого из нескольких сотен. */
export async function enqueueNoticeBatch(exec:DbExecutor,notices:readonly Notice[]):Promise<void> {
  if(!notices.length)return;
  if(notices.some(notice=>!notice.key.trim()))throw new Error("Пустой ключ уведомления");
  await exec.query(`insert into outbox(event_type,payload,dedup_key)
    select 'notification.requested',n.value || jsonb_build_object('isTest',coalesce((n.value->>'isTest')::boolean,p.is_test)),n.value->>'key'
    from jsonb_array_elements($1::text::jsonb) n(value) join person p on p.id=(n.value->>'personId')::uuid
    on conflict(dedup_key) where dedup_key is not null do nothing`,[JSON.stringify(notices.map(noticePayload))]);
}
export async function recipientActor(
  exec: DbExecutor,
  personId: string,
): Promise<Actor | null> {
  const [row] = await exec.query<{ id: string }>(
    "select p.id from profile p join person n on n.id=p.person_id where p.person_id=$1 and p.archived_at is null and n.status='active'",
    [personId],
  );
  if (!row) return null;
  const repo = new SqlAdminRepo(),
    profile = await repo.getProfile(exec, row.id);
  return profile ? buildActorForProfile(repo, exec, profile, new Date()) : null;
}
export async function noticeAllowed(
  exec: DbExecutor,
  actor: Actor,
  notice: NoticeOptions,
): Promise<boolean> {
  if (notice.isTest !== undefined && notice.isTest !== actor.person.isTest) {
    return false;
  }
  if (notice.accessApplicationId || notice.type === "access_application") {
    if (!notice.accessApplicationId || !await gateNoticeAllowed(exec, actor, notice.accessApplicationId, notice.audience, notice.accessApplicationManager)) return false;
  }
  if(notice.initiativeId || notice.initiativeReview!==undefined){if(!notice.initiativeId || !await initiativeNoticeAllowed(exec,actor,notice.initiativeId,notice.initiativeReview))return false;}
  if(notice.moderationActionId && !await moderationNoticeAllowed(exec,actor,notice.moderationActionId))return false;
  if(notice.pollId || notice.pollEvent){
    if(!notice.pollId || !notice.pollEvent || !await pollNoticeAllowed(exec,actor,notice.pollId,notice.pollEvent))return false;
  }
  if (notice.financialVersionId && (!notice.publicationId || notice.audience !== "publication")) return false;
  if (notice.financialObligationId) {
    const [duty] = await exec.query<{ building_ids: string[]; is_test: boolean; completed_at: string | null; prepared_by: string; reviewer_id: string; publisher_id: string }>(
      "select building_ids,is_test,completed_at,prepared_by,reviewer_id,publisher_id from financial_obligation where id=$1", [notice.financialObligationId]);
    if (!duty || duty.completed_at || !financialScope(actor, duty.building_ids, duty.is_test)) return false;
    if (![duty.prepared_by, duty.reviewer_id, duty.publisher_id].includes(actor.person.id) &&
      !can(actor, "publication.approve", { publicationAccess: { buildingIds: duty.building_ids, isTest: duty.is_test, published: false, member: false } }).allow) return false;
  }
  if (notice.documentId) {
    try { await requireDocument(exec, actor, notice.documentId); }
    catch (error) {
      if (!(error instanceof ApiError) || !["NOT_FOUND", "FORBIDDEN"].includes(error.code)) throw error;
      return false;
    }
  }
  if (notice.registrationAccess) {
    const { premisesId, role } = notice.registrationAccess;
    if (premisesId === null) {
      if (!can(actor, "registration.review").allow || !actor.assignments.some(a =>
        ["chairman", "tech_admin", role].includes(a.role))) return false;
    } else {
      const [premises] = await exec.query<
        { building_id: string; is_test: boolean }
      >(
        "select building_id,is_test from premises where id=$1",
        [premisesId],
      );
      if (!premises || premises.is_test !== actor.person.isTest) return false;
      if (role === "owner") {
        const [owner] = await exec.query(
          "select id from connection where person_id=$1 and premises_id=$2 and role='owner' and status='active'",
          [actor.person.id, premisesId],
        );
        if (!owner) return false;
      } else if (
        !can(actor, "registration.review").allow ||
        !actor.assignments.some((a) =>
          a.role === "chairman" ||
          (a.role === role && a.scopeBuildingIds?.includes(premises.building_id))
        )
      ) return false;
    }
  }
  if (notice.taskId) {
    try {
      await requireTask(
        exec,
        actor,
        notice.taskId,
        notice.audience === "staff" ? "task.manage" : "task.read",
      );
    } catch (e) {
      if (
        e instanceof ApiError && ["NOT_FOUND", "FORBIDDEN"].includes(e.code)
      ) return false;
      throw e;
    }
  }
  if (notice.requestId) {
    try {
      await requireRequest(
        exec,
        actor,
        notice.requestId,
        notice.audience === "staff" ? "request.manage" : "request.read",
      );
    } catch (e) {
      if (
        e instanceof ApiError && ["NOT_FOUND", "FORBIDDEN"].includes(e.code)
      ) return false;
      throw e;
    }
  }
  if (notice.messageId) {
    if (!notice.requestId) return false;
    const [message] = await exec.query(
      "select id from message where id=$1 and request_id=$2 and channel='resident' and restricted_at is null",
      [notice.messageId, notice.requestId],
    );
    if (!message) return false;
  }
  if (notice.signalId) {
    const [signal] = await exec.query<
      { building_id: string; is_test: boolean; responsible_person_id: string }
    >(
      "select building_id,is_test,responsible_person_id from emergency_signal where id=$1",
      [notice.signalId],
    );
    if (
      !signal ||
      !can(actor, "incident.manage", {
        incidentAccess: {
          buildingIds: [signal.building_id],
          isTest: signal.is_test,
          responsibleId: signal.responsible_person_id,
          published: false,
          member: false,
        },
      }).allow
    ) return false;
  }
  if (notice.incidentId && !notice.scope) {
    try {
      await requireIncident(exec, actor, notice.incidentId, "incident.manage");
    } catch (e) {
      if (
        e instanceof ApiError && ["NOT_FOUND", "FORBIDDEN"].includes(e.code)
      ) return false;
      throw e;
    }
  }
  if (
    notice.type === "incident" && notice.audience === "staff" &&
    !can(actor, "incident.manage", {
      incidentAccess: {
        buildingIds: notice.buildingIds ?? [],
        isTest: actor.person.isTest,
        responsibleId: actor.person.id,
        published: false,
        member: false,
      },
    }).allow
  ) return false;
  if (notice.publicationId) {
    const [publication] = await exec.query<{ id: string; kind: string; state: string }>(
      "select id,kind,state from publication where id=$1 and is_test=$2",
      [notice.publicationId, actor.person.isTest],
    );
    if (!publication) return false;
    if (notice.financialVersionId && publication.kind !== "financial_report") return false;
    if (publication.kind === "financial_report" && notice.audience === "publication") {
      if (notice.financialVersionId) {
        if (!await financialNoticeAllowed(exec, actor, publication.id, notice.financialVersionId, notice.scope?.map(s => s.building_id) ?? notice.buildingIds ?? [])) return false;
      } else {
      const owners = await financialOwnerBuildings(exec, actor), targets = notice.scope?.map(s => s.building_id) ?? notice.buildingIds ?? [];
      if (!targets.some(id => owners.includes(id))) return false;
      if (!(await publicFinancialHeads(exec, actor, [publication.id])).length) return false;
      }
    } else if (publication.state !== "published") return false;
  }
  if (notice.scope && !await audienceMember(exec, actor, notice.scope)) {
    return false;
  }
  if (notice.audience === "publication") {
    const [access] = await exec.query<{ ok: boolean }>(
      `select exists(select 1 from connection c join premises p on p.id=c.premises_id where c.person_id=$1 and c.status='active' and p.is_test=$3 and p.building_id=any($2::uuid[])) as ok`,
      [actor.person.id, notice.buildingIds ?? [], actor.person.isTest],
    );
    return access?.ok ?? false;
  }
  return true;
}
export async function preference(
  exec: DbExecutor,
  personId: string,
  type: EventType,
): Promise<PreferenceMode> {
  const [row] = await exec.query<{ mode: PreferenceMode }>(
    "select mode from notification_pref where person_id=$1 and event_type=$2",
    [personId, type],
  );
  return deliveryMode(type, row?.mode);
}
export async function getPreferences(exec: DbExecutor, actor: Actor) {
  if (!can(actor, "notification.preferences").allow) {
    throw new ApiError("FORBIDDEN");
  }
  const rows = await exec.query<{ event_type: string; mode: PreferenceMode }>(
    "select event_type,mode from notification_pref where person_id=$1",
    [actor.person.id],
  );
  return {
    language: actor.profile.language,
    items: ["publication", "work.report", "request.status"].map(
      (event_type) => ({
        event_type,
        mode: rows.find((r) => r.event_type === event_type)?.mode ??
          "immediate",
      }),
    ),
    mandatory: ["request.required", "incident", "staff.roles"],
  };
}
export async function setPreference(
  deps: RegistryDeps,
  actor: Actor,
  type: unknown,
  mode: unknown,
  language?: unknown,
) {
  if (
    !can(actor, "notification.preferences").allow ||
    actor.person.status !== "active"
  ) throw new ApiError("FORBIDDEN");
  if (
    typeof type !== "string" ||
    !["publication", "work.report", "request.status"].includes(type) ||
    !["immediate", "digest", "off"].includes(String(mode)) ||
    (type === "request.status" && mode === "digest") ||
    (language !== undefined && !["ru", "kk"].includes(String(language)))
  ) {
    throw new ApiError(
      "VALIDATION_FAILED",
      "Обязательные уведомления не отключаются",
    );
  }
  return deps.db.transaction(async (exec) => {
    await exec.query(
      "insert into notification_pref(person_id,event_type,mode) values ($1,$2,$3) on conflict(person_id,event_type) do update set mode=excluded.mode,updated_at=now()",
      [actor.person.id, type, mode],
    );
    if (language) {
      await exec.query("update profile set language=$2 where id=$1", [
        actor.profile.id,
        language,
      ]);
    }
    await recordAudit(
      deps,
      exec,
      actor,
      "notification.preferences",
      "person",
      actor.person.id,
      [],
      null,
      { event_type: type, mode, language },
    );
    return getPreferences(exec, {
      ...actor,
      profile: {
        ...actor.profile,
        language: (language ?? actor.profile.language) as "ru" | "kk",
      },
    });
  });
}
export async function dispatchNotices(
  deps: RegistryDeps,
  deadline = Date.now() + 45000,
  accessApplicationsOnly = false,
): Promise<number> {
  return deps.db.transaction(async (exec) => {
    const rows = await exec.query<{ id: string; payload: unknown }>(
      `select id,payload from outbox where event_type='notification.requested' and processed_at is null and attempts<5 and next_attempt_at<=now()
       ${accessApplicationsOnly ? "and payload->>'type'='access_application'" : ""}
       order by case when payload->>'type'='incident' or
         (payload->>'type'='access_application' and payload->>'audience'='staff') then 0 else 1 end,id
       for update skip locked limit 100`,
    );
    const templates = await loadTemplateStore(exec);
    let count = 0;
    for (const row of rows) {
      if (Date.now() >= deadline) break;
      await exec.query("savepoint notice_dispatch");
      try {
        const n = jsonValue<Notice>(row.payload),
          actor = await recipientActor(exec, n.personId);
        if (actor && await noticeAllowed(exec, actor, n)) {
          const type = n.type ?? "personal",
            mode = await preference(exec, n.personId, type);
          // У выпусков, поставленных в очередь до добавления даты, снимок неполный.
          if (n.publicationId && n.template && n.vars?.published_at === undefined &&
              getTemplate(n.template)?.variables.some(v => v.name === "published_at")) {
            const [release] = n.financialVersionId
              ? await exec.query<{ published_at: string; body: string }>(
                "select published_at,body from financial_publication_version where id=$1 and publication_id=$2",
                [n.financialVersionId, n.publicationId],
              )
              : await exec.query<{ published_at: string; body?: string }>(
                "select published_at from publication where id=$1", [n.publicationId],
              );
            n.vars = { body: release?.body ?? "", ...n.vars, published_at: fmtDate(release?.published_at) };
          }
          const text = renderNotice(
            n.template
              ? { template: n.template, vars: n.vars ?? {} }
              : n.text ?? "",
            actor.profile.language,
            templates,
          );
          if (mode === "digest") {
            await exec.query(
              "insert into notification_digest_item(recipient_person_id,event_type,dedup_key,text,building_ids,is_test,event_ref,bot) values ($1,$2,$3,$4,$5::uuid[],$6,$7::text::jsonb,coalesce($8,'resident')) on conflict(dedup_key) do nothing",
              [
                n.personId,
                type,
                n.key,
                text,
                n.buildingIds ?? [],
                actor.person.isTest,
                JSON.stringify({
                  scope: n.scope,
                  publicationId: n.publicationId,
                  documentId: n.documentId,
                  financialObligationId: n.financialObligationId,
                  financialVersionId: n.financialVersionId,
                  pollId:n.pollId,pollEvent:n.pollEvent,moderationActionId:n.moderationActionId,initiativeId:n.initiativeId,initiativeReview:n.initiativeReview,
                }),
                n.bot ?? null,
              ],
            );
          } else if (mode === "immediate") {
            const parts = notificationParts(text);
            // Точка входа (срез C): кнопка открытия карточки на последней части.
            // Номер резолвим по id здесь — команды принимают и номер, и UUID,
            // но пользователь видит привычный номер, а карточка открывается тем
            // же кодом, что и по текстовой команде (PDP и аудит общие).
            let markup: unknown = null;
            if (n.accessApplicationId && n.audience === "resident") {
              markup = inlineMarkup([[btn(messageButton(templates, actor.profile.language, "access_application.controls", "open"),
                `/gateapplication ${n.accessApplicationId}`)]]);
            } else if (n.accessApplicationId && n.audience === "staff") {
              const [app] = await exec.query<{ version: number }>(
                "select version from access_application where id=$1 and state='new'", [n.accessApplicationId],
              );
              const open = btn(messageButton(templates, actor.profile.language, "access_application.controls", "open"),
                `/gastaff ${n.accessApplicationId}`);
              markup = inlineMarkup([[
                open,
                ...(app ? [btn(messageButton(templates, actor.profile.language, "access_application.controls", "accept"),
                  `/gaaccept ${n.accessApplicationId} ${app.version}`)] : []),
              ]]);
            } else if (n.requestId) {
              const [r] = await exec.query<{ number: string }>(
                "select number from request where id=$1",
                [n.requestId],
              );
              if (r) {
                markup =
                  // Сводка загрузки мастера (REQ-03): «Сохранить запрос» и
                  // «В главное меню» одной строкой; callback_data — точные
                  // команды сценария.
                  n.template && getTemplate(n.template)?.buttons?.some((b) =>
                      b.id === "save"
                    )
                    ? inlineMarkup([[
                      btn(
                        messageButton(
                          templates,
                          actor.profile.language,
                          n.template,
                          "save",
                        ),
                        "/sendrequest",
                      ),
                      btn(
                        messageButton(
                          templates,
                          actor.profile.language,
                          n.template,
                          "menu",
                        ),
                        "/cancel",
                      ),
                    ]])
                    : n.template && getTemplate(n.template)?.buttons?.some((b) =>
                      b.id === "request"
                    )
                    ? inlineMarkup([[
                      btn(
                        messageButton(
                          templates,
                          actor.profile.language,
                          n.template,
                          "request",
                        ),
                        `${n.bot === "worker" ? "/staffrequest" : "/request"} ${r.number}`,
                      ),
                    ]])
                    : entryMarkup("request", r.number, actor.profile.language, n.bot);
              }
            } else if (n.taskId) {
              const [t] = await exec.query<{ number: string }>(
                "select number from task where id=$1",
                [n.taskId],
              );
              if (t) {
                markup =
                  n.template && getTemplate(n.template)?.buttons?.some((b) =>
                      b.id === "task"
                    )
                    ? inlineMarkup([[
                      btn(
                        messageButton(
                          templates,
                          actor.profile.language,
                          n.template,
                          "task",
                        ),
                        `/task ${t.number}`,
                      ),
                    ]])
                    : entryMarkup("task", t.number, actor.profile.language);
              }
            }
            if(n.initiativeId)markup=inlineMarkup([[btn(messageButton(templates,actor.profile.language,n.template??"notices.initiatives.review","open"),`/initiative ${n.initiativeId}`)]]);
            if(n.moderationActionId)markup=inlineMarkup([[btn(messageButton(templates,actor.profile.language,n.template??"notices.initiatives.moderation_hidden","open"),`/im ${n.moderationActionId}`)]]);
            if(n.pollId && (n.pollEvent==="opened" || n.pollEvent==="reminder")){
              const poll=await pollRow(exec,n.pollId);
              markup=inlineMarkup(pollOptionRows(poll.options,actor.profile.language,templates,index=>`/pv ${poll.id} ${index}`));
            }else if(n.pollId){
              markup=inlineMarkup([[btn(messageButton(templates,actor.profile.language,n.template??"notices.polls.closed","open"),`/poll ${n.pollId}`)]]);
            }
            const residentPublicationId = n.audience === "publication" && n.bot !== "worker" ? n.publicationId : undefined;
            if (residentPublicationId || n.financialVersionId) {
              const buttons = [];
              if (residentPublicationId) {
                buttons.push([publicationButton(templates, actor.profile.language, residentPublicationId)]);
              }
              if (n.financialVersionId) {
                buttons.push([btn(messageButton(templates, actor.profile.language, n.template ?? "notices.financial.published", "open"), `/fv ${n.financialVersionId}`)]);
              }
              markup = inlineMarkup(buttons);
            } else if (n.financialObligationId) {
              markup = inlineMarkup([[btn(messageButton(templates, actor.profile.language, "notices.financial.obligation", "open"), `/fd ${n.financialObligationId}`)]]);
            }
            if (markup === null && n.audience === "publication") {
              const outage = n.template === "notices.publications.outage_updated" ||
                n.template === "notices.publications_service_broadcast_publication_1_pending" ||
                n.template === "notices.publications_service_broadcast_publication_1_restored";
              const target = n.incidentId ? `/incident ${n.incidentId}`
                : outage && n.publicationId ? `/publication ${n.publicationId}` : undefined;
              if (target) markup = inlineMarkup([[btn(messageButton(
                templates, actor.profile.language, "notices.resident_alerts.controls", "open",
              ), target)]]);
            }
            if (markup === null && n.miniAppAddPremises && n.bot !== "worker") {
              markup = inlineMarkup([[btn(messageButton(
                templates, actor.profile.language, "notices.registration.access_approved", "add",
              ), "/add")]]);
            }
            if (markup === null && n.template === "notices.registry_service_mutate_registry_2" && n.bot !== "worker") {
              markup = inlineMarkup([[btn(messageButton(
                templates, actor.profile.language, n.template, "objects",
              ), "/objects")]]);
            }
            // Фолбэк навигации (бот жителей): уведомлениям без карточной
            // кнопки с задекларированной «В главное меню» (например, отказ
            // переноса файла) достаточно одной кнопки выхода в меню.
            if (
              markup === null && n.bot !== "worker" && n.template &&
              getTemplate(n.template)?.buttons?.some((b) => b.id === "menu")
            ) {
              markup = inlineMarkup([[
                btn(
                  messageButton(templates, actor.profile.language, n.template, "menu"),
                  "/cancel",
                ),
              ]]);
            }
            for (const [index, part] of parts.entries()) {
              await exec.query(
                `insert into notification(telegram_user_id,text,dedup_key,recipient_person_id,channel,event_type,event_ref,important,priority,request_id,audience,is_test,task_id,bot,reply_markup)
 select telegram_user_id,$2,$3,person_id,case when is_test then 'simulator' else 'telegram' end,$4,$5::text::jsonb,$6,$7,$8,$9,is_test,$10,coalesce($11,'resident'),$12::text::jsonb from profile where id=$1 on conflict(dedup_key) do nothing`,
                [
                  actor.profile.id,
                  part,
                  index === 0 ? n.key : `${n.key}:part:${index + 1}`,
                  type,
                  JSON.stringify({
                    buildingIds: n.buildingIds ?? [],
                    registrationAccess: n.registrationAccess,
                    messageId: n.messageId,
                    scope: n.scope,
                    incidentId: n.incidentId,
                    signalId: n.signalId,
                    publicationId: n.publicationId,
                    documentId: n.documentId,
                    financialObligationId: n.financialObligationId,
                    financialVersionId: n.financialVersionId,
                    accessApplicationId: n.accessApplicationId,
                    accessApplicationManager: n.accessApplicationManager,
                    miniAppRequestAction: n.miniAppRequestAction,
                    miniAppAddPremises: n.miniAppAddPremises,
                  pollId:n.pollId,pollEvent:n.pollEvent,moderationActionId:n.moderationActionId,initiativeId:n.initiativeId,initiativeReview:n.initiativeReview,
                  }),
                  type === "staff.roles" || (n.important ?? type === "request.required"),
                  type === "incident" || (type === "access_application" && n.audience === "staff") ? 0 : 1,
                  n.requestId ?? null,
                  n.audience ?? "personal",
                  n.taskId ?? null,
                  n.bot ?? null,
                  // Разметка уходит с последней частью: кнопки завершают сообщение.
                  index === parts.length - 1 && markup !== null
                    ? JSON.stringify(markup)
                    : null,
                ],
              );
            }
            await enqueuePublicationFiles(exec, actor.profile.id, n.key, type, {
              publicationId: n.publicationId, financialVersionId: n.financialVersionId,
              scope: n.scope, buildingIds: n.buildingIds,
            }, 1);
          }
        }
        await exec.query("update outbox set processed_at=now() where id=$1", [
          row.id,
        ]);
        await exec.query("release savepoint notice_dispatch");
      } catch {
        await exec.query("rollback to savepoint notice_dispatch");
        const [failed] = await exec.query<{ attempts: number }>(
          "update outbox set attempts=attempts+1,last_error='DISPATCH_FAILED',next_attempt_at=now()+interval '5 minutes' where id=$1 returning attempts",
          [row.id],
        );
        if (failed?.attempts === 5) {
          const n = jsonValue<Notice>(row.payload);
          // Ошибка подготовки тоже видна в журнале; содержимое события не раскрываем.
          // При недоступной БД вся транзакция откатится и событие останется повторяемым.
          await exec.query(
            `insert into notification(telegram_user_id,text,dedup_key,recipient_person_id,channel,event_type,event_ref,important,request_id,audience,is_test,state,attempts,last_error,task_id,bot)
 select telegram_user_id,(case when language='kk' then 'Хабарламаны дайындау мүмкін болмады' else 'Не удалось подготовить уведомление' end),$2,person_id,case when is_test then 'simulator' else 'telegram' end,$3,$4::text::jsonb,$5,$6,$7,is_test,'failed',5,'DISPATCH_FAILED',$8,coalesce($9,'resident') from profile where person_id=$1 and archived_at is null on conflict(dedup_key) do nothing`,
            [
              n.personId,
              n.key,
              n.type ?? "personal",
              JSON.stringify({
                buildingIds: n.buildingIds ?? [],
                registrationAccess: n.registrationAccess,
                accessApplicationId: n.accessApplicationId,
                accessApplicationManager: n.accessApplicationManager,
                pollId:n.pollId,pollEvent:n.pollEvent,moderationActionId:n.moderationActionId,initiativeId:n.initiativeId,initiativeReview:n.initiativeReview,
              }),
              n.type === "staff.roles" || (n.important ?? n.type === "request.required"),
              n.requestId ?? null,
              n.audience ?? "personal",
              n.taskId ?? null,
              n.bot ?? null,
            ],
          );
        }
        await exec.query("release savepoint notice_dispatch");
      }
      count++;
    }
    return count;
  });
}
