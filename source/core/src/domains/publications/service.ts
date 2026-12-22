import { templateNotice } from "../../templates/notice.ts";
import type { Actor } from "../../pdp/types.ts";
import type { DbExecutor } from "../../db/client.ts";
import { can } from "../../pdp/evaluate.ts";
import { ApiError } from "../../errors/api.ts";
import { recordAudit, type RegistryDeps } from "../registry/service.ts";
import { invalid, type Row } from "../registry/validation.ts";
import { content, dateInput } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { checkVersion } from "../requests/fsm.ts";
import { buildingInput, requireCommon } from "../tasks/common.ts";
import { audienceMember } from "../incidents/audience.ts";
import { broadcastBuildingCodes, queueBroadcast } from "../incidents/broadcast.ts";
import { listPublicAlertUpdates } from "../incidents/public-updates.ts";
import { fmtDate, fmtInterval, isUuid } from "../../bot/text.ts";
import { responsibleInput } from "../incidents/service.ts";
import { validatePublicationRelease } from "./policy.ts";
import { financialArchive, publicFinancialHeads } from "./financial-access.ts";
import { prepareFinancialVersion, approveFinancialVersion, checkFinancialRelease, markFinancialPublished } from "./financial-store.ts";
import { checkedDocumentVersions } from "../documents/provider.ts";
import { publicationDocumentSelection } from "./pinned-documents.ts";
import { financialPublicationNotice } from "./financial-notices.ts";
export interface Publication extends Row {
  id: string;
  kind: string;
  state: string;
  title: string;
  body: string;
  version: number;
  is_test: boolean;
  requires_document: boolean;
  approved_by: string | null;
  common_work_id: string | null;
  publish_at: string | null;
  created_by: string;
}

function isDeletableDraft(row: Publication) {
  return row.state === "draft" && row.kind !== "financial_report" && !row.published_at;
}
export async function publicationScope(exec: DbExecutor, id: string) {
  const rows = await exec.query<{ building_id: string }>(
    "select building_id from publication_scope where publication_id=$1 order by building_id",
    [id],
  );
  return rows.map((r) => ({ ...r, premises_ids: [] }));
}
export async function requirePublication(
  exec: DbExecutor,
  actor: Actor,
  id: string,
  action: "publication.read" | "publication.manage" | "publication.approve" =
    "publication.read",
  lock = false,
) {
  const [row] = await exec.query<Publication>(
    `select * from publication where id=$1${lock ? " for update" : ""}`,
    [id],
  );
  if (!row || (row.state === "deleted" && action !== "publication.manage")) throw new ApiError("NOT_FOUND");
  const scope = await publicationScope(exec, id),
    financial = row.kind === "financial_report",
    head = financial && action === "publication.read" ? (await publicFinancialHeads(exec, actor, [id]))[0] : null,
    resource = {
      publicationAccess: {
        buildingIds: scope.map((s) => s.building_id),
        isTest: row.is_test,
        financial, owner: !!head,
        published: financial ? !!head : row.state === "published",
        member: !financial && action === "publication.read" &&
          await audienceMember(exec, actor, scope),
      },
    };
  if (!can(actor, action, resource).allow) {
    throw new ApiError(
      action === "publication.read" ? "NOT_FOUND" : "FORBIDDEN",
    );
  }
  return { row, scope, resource };
}
export async function publicationLog(
  deps: RegistryDeps,
  exec: DbExecutor,
  actor: Actor,
  row: Publication,
  buildings: string[],
  action: string,
  reason: string | null = null,
) {
  await exec.query(
    "insert into publication_log(publication_id,actor_person_id,action,version,snapshot,reason) values($1,$2,$3,$4,$5::text::jsonb,$6)",
    [row.id, actor.person.id, action, row.version, JSON.stringify(row), reason],
  );
  await recordAudit(
    deps,
    exec,
    actor,
    `publication.${action}`,
    "publication",
    row.id,
    buildings,
    null,
    { state: row.state, version: row.version, kind: row.kind },
    reason ?? undefined,
  );
}
export async function savePublication(
  deps: RegistryDeps,
  actor: Actor,
  id: string | null,
  input: Row,
  key: unknown,
) {
  return deps.db.transaction((exec) =>
    idempotent(
      exec,
      actor,
      `publication.save:${id ?? "new"}`,
      key,
      input,
      async () => {
        const old = id
          ? (await requirePublication(
            exec,
            actor,
            id,
            "publication.manage",
            true,
          )).row
          : null;
        if (old) {
          checkVersion(old.version, input.expected_version);
          if (!["draft", "pending_approval"].includes(old.state) && !(old.kind === "financial_report" && old.state === "published")) {
            invalid(
              "Редактирование доступно только до публикации/планирования",
            );
          }
        }
        const buildings = await buildingInput(exec, actor, input.building_ids),
          kind = String(input.kind ?? old?.kind);
        if (
          !["announcement", "outage", "work_report", "financial_report"]
            .includes(kind)
        ) invalid("Выберите вид публикации");
        if (old?.financial_version_id && kind !== "financial_report") invalid("Вид финансового отчёта с историей выпуска не меняется");
        const reason = old && (kind === "financial_report" || old.kind === "financial_report" || old.requires_document || input.requires_document)
          ? content(input.reason, "причину изменения публикации") : null;
        if (typeof input.requires_document !== "boolean") {
          invalid(
            "Укажите, требуется ли утверждённый документ-основание",
          );
        }
        const commonWorkId = kind === "work_report" ? input.common_work_id ?? old?.common_work_id ?? null : null;
        if (commonWorkId !== null) {
          const work = await requireCommon(
            exec,
            actor,
            content(commonWorkId, "поле «Принятая общая работа»"),
          );
          if (
            work.state !== "completed" ||
            !work.building_ids.every((b) => buildings.includes(b))
          ) invalid("Нужна принятая общая работа в выбранной области");
        }
        let start: string | null = null,
          end: string | null = null,
          responsible: string | null = null,
          service: string | null = null;
        if (kind === "outage") {
          start = dateInput(input.planned_start);
          end = dateInput(input.planned_end);
          if (end <= start) invalid("Проверьте даты отключения");
          service = content(input.service);
          responsible = await responsibleInput(
            exec,
            actor,
            input.responsible_person_id,
            buildings.map((building_id) => ({ building_id })),
          );
        }
        const values = [
          kind === "work_report" && input.title == null ? old?.title ?? "Отчёт о работе" : content(input.title, "поле «Название»"),
          kind === "work_report" && (input.body == null || (typeof input.body === "string" && !input.body.trim()))
            ? ""
            : content(input.body, "поле «Текст для жителей»"),
          kind,
          actor.person.isTest,
          kind === "financial_report" || input.requires_document,
          commonWorkId,
          start,
          end,
          responsible,
          service,
        ];
        const [row] = old
          ? await exec.query<Publication>(
            "update publication set title=$1,body=$2,kind=$3,is_test=$4,requires_document=$5,common_work_id=$6,planned_start=$7,planned_end=$8,responsible_person_id=$9,service=$10,approved_by=null,approval_note=null,state='draft',version=version+1 where id=$11 returning *",
            [...values, id],
          )
          : await exec.query<Publication>(
            "insert into publication(title,body,kind,is_test,requires_document,common_work_id,planned_start,planned_end,responsible_person_id,service,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *",
            [...values, actor.person.id],
          );
        if (
          old &&
          (old.common_work_id !== commonWorkId || old.kind !== kind)
        ) {
          await exec.query(
            "delete from publication_attachment where publication_id=$1",
            [old.id],
          );
        }
        await exec.query(
          "delete from publication_scope where publication_id=$1",
          [row!.id],
        );
        for (const building of buildings) {
          await exec.query(
            "insert into publication_scope(publication_id,building_id) values($1,$2)",
            [row!.id, building],
          );
        }
        if (kind === "financial_report") await prepareFinancialVersion(exec, actor, row!.id, input);
        else if (input.document_version_ids !== undefined) {
          const ids = input.document_version_ids;
          if (!Array.isArray(ids) || ids.length > 31 || ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) invalid("Выберите версии документов-оснований (до 31)");
          if (ids.length) await checkedDocumentVersions(exec, actor, ids, buildings);
          await exec.query("delete from publication_document where publication_id=$1", [row!.id]);
          for (const document of ids) await exec.query("insert into publication_document(publication_id,document_version_id) values($1,$2)", [row!.id, document]);
        }
        const [saved] = await exec.query<Publication>("select * from publication where id=$1", [row!.id]);
        await publicationLog(deps, exec, actor, saved!, buildings, "saved", reason);
        return saved!;
      },
      (r) => requirePublication(exec, actor, r.id, "publication.manage"),
    )
  );
}
export async function releaseChecks(exec: DbExecutor, row: Publication, actor: Actor, publishFinancial = false) {
  const [work] = row.common_work_id
    ? await exec.query<{ state: string }>(
      "select state from common_work where id=$1 for update",
      [row.common_work_id],
    )
    : [];
  const invalidMedia = await exec.query(
    `select p.attachment_id from publication_attachment p join attachment a on a.id=p.attachment_id left join task t on t.id=a.task_id
 where p.publication_id=$1 and (
   $2<>'work_report' or a.status<>'complete' or
   case when a.owner_type='publication' then a.owner_id is distinct from p.publication_id
   else t.common_work_id is distinct from $3::uuid or t.state is distinct from 'accepted_admin'
     or a.task_report_id is distinct from (select r.id from task_report r where r.task_id=t.id order by r.version desc limit 1)
   end
 )`,
    [row.id, row.kind, row.common_work_id],
  );
  if (invalidMedia.length) {
    invalid(
      "Выбранные медиа больше не относятся к принятому результату работы",
    );
  }
  if (row.kind === "work_report" && !row.common_work_id && !row.body.trim()) {
    const [file] = await exec.query("select attachment_id from publication_attachment where publication_id=$1 limit 1", [row.id]);
    if (!file) invalid("Добавьте текст для жителей или вложение к отчёту");
  }
  if (row.kind === "financial_report") {
    if (publishFinancial) await markFinancialPublished(exec, actor, row.id);
    else await checkFinancialRelease(exec, actor, row.id);
    return;
  }
  let documentApproved = false;
  if (row.requires_document) {
    const pins = await exec.query<{ document_version_id: string }>("select document_version_id from publication_document where publication_id=$1 order by document_version_id", [row.id]);
    if (pins.length) {
      await checkedDocumentVersions(exec, actor, pins.map(p => p.document_version_id), (await publicationScope(exec, row.id)).map(s => s.building_id));
      documentApproved = true;
    }
  }
  validatePublicationRelease({
    ...row,
    documentApproved,
    workCompleted: work?.state === "completed",
    standaloneWorkReport: row.common_work_id === null,
  });
}
export async function broadcastPublication(exec: DbExecutor, row: Publication, outageUpdated = false) {
  if (row.kind === "financial_report") {
    const notice = await financialPublicationNotice(exec, row.id, String(row.financial_version_id), row.is_test);
    await queueBroadcast(exec, { ...notice, type: "publication", isTest: row.is_test, publicationId: row.id });
    return;
  }
  const scope = await publicationScope(exec, row.id);
  const outage = row.kind === "outage";
  const buildings = outage ? [...(await broadcastBuildingCodes(exec, scope)).values()].join(", ") : "";
  const template = !outage ? "notices.publications_service_broadcast_publication_1"
    : row.restored_at ? "notices.publications_service_broadcast_publication_1_restored"
    : outageUpdated ? "notices.publications.outage_updated"
    : "notices.publications_service_broadcast_publication_1_pending";
  await queueBroadcast(exec, {
    key: `publication:${row.id}:${row.version}`,
    type: row.kind === "work_report" ? "work.report" : "publication",
    text: templateNotice(template, {
      row_title: row.title, row_body: row.body, buildings, published_at: fmtDate(row.published_at),
      interval: outage ? fmtInterval(row.planned_start, row.planned_end) : "",
      restored_at: row.restored_at ? fmtDate(row.restored_at) : "",
    }),
    scope,
    isTest: row.is_test,
    publicationId: row.id,
  });
}
export async function transitionPublication(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  input: Row,
  key: unknown,
) {
  return deps.db.transaction((exec) =>
    idempotent(
      exec,
      actor,
      `publication.transition:${id}`,
      key,
      input,
      async () => {
        const action = content(input.action);
        const { row, scope } = await requirePublication(
          exec,
          actor,
          id,
          action === "approve" ? "publication.approve" : "publication.manage",
          true,
        );
        checkVersion(row.version, input.expected_version);
        const reason = action === "archive"
          ? typeof input.reason === "string" && input.reason.trim() ? content(input.reason, "причину действия") : null
          : row.kind === "financial_report" || row.requires_document ? content(input.reason, "причину действия") : null;
        let state = row.state, publishAt: string | null = null;
        if (
          action === "submit_approval" && row.state === "draft" &&
          row.kind === "financial_report"
        ) state = "pending_approval";
        else if (action === "approve" && row.state === "pending_approval") {
          content(input.approval_note, "основание внешнего согласования");
          if (row.kind === "financial_report") await approveFinancialVersion(exec, actor, id, input.approval_note);
          await exec.query(
            "update publication set approved_by=$2,approval_note=$3 where id=$1",
            [id, actor.person.id, input.approval_note],
          );
          state = "draft";
        } else if (
          ["publish", "schedule"].includes(action) && row.state === "draft"
        ) {
          await releaseChecks(exec, row, actor, action === "publish");
          if (action === "schedule") {
            publishAt = dateInput(input.publish_at);
            if (Date.parse(publishAt) <= Date.now()) {
              invalid("Выберите будущее время");
            }
            state = "scheduled";
          } else state = "published";
        } else if (
          action === "archive" && ["published", "scheduled"].includes(row.state)
        ) {
          state = "archived";
        } else if (action === "delete" && isDeletableDraft(row)) {
          state = "deleted";
        } else if (
          action === "restore" && row.state === "published" &&
          row.kind === "outage" && !row.restored_at
        ) {
          const restored = dateInput(input.restored_at);
          if (Date.parse(restored) > Date.now()) {
            invalid("Восстановление должно быть фактическим");
          }
          const method = content(input.restoration_method);
          await exec.query(
            "update publication set restored_at=$2,restoration_method=$3,body=$4 where id=$1",
            [id, restored, method, content(input.body, "обновление")],
          );
        } else if (
          action === "update_outage" && row.state === "published" &&
          row.kind === "outage" && !row.restored_at
        ) {
          const end = dateInput(input.planned_end);
          if (
            Date.parse(end) <= new Date(String(row.planned_start)).getTime()
          ) invalid("Конец должен быть позже начала");
          await exec.query(
            "update publication set planned_end=$2,body=$3 where id=$1",
            [id, end, content(input.body)],
          );
        } else throw new ApiError("INVALID_TRANSITION");
        const [updated] = await exec.query<Publication>(
          "update publication set state=$2,publish_at=$3,scheduled_by=case when $2='scheduled' then $4::uuid else null end,published_at=case when $2='published' then coalesce(published_at,now()) else published_at end,version=version+1 where id=$1 returning *",
          [id, state, publishAt, actor.person.id],
        );
        await publicationLog(
          deps,
          exec,
          actor,
          updated!,
          scope.map((s) => s.building_id),
          action,
          reason,
        );
        if (state === "published") await broadcastPublication(exec, updated!, action === "update_outage");
        return updated!;
      },
      () =>
        requirePublication(
          exec,
          actor,
          id,
          input.action === "approve"
            ? "publication.approve"
            : "publication.manage",
        ),
    )
  );
}
export async function listPublications(deps: RegistryDeps, actor: Actor) {
  return (await listPublicationPage(deps, actor, 0)).items;
}

export async function listPublicationPage(deps: RegistryDeps, actor: Actor, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0) invalid("Некорректная страница публикаций");
  const rows = await deps.db.query<Publication>(
    `select p.*, author.full_name as author_name from publication p
     join person author on author.id=p.created_by
     where p.is_test=$1 and p.state<>'deleted' order by p.created_at desc, p.id desc limit 201 offset $2`,
    [actor.person.isTest, offset],
  );
  const next_offset = rows.length > 200 ? offset + 200 : null;
  const page = rows.slice(0, 200);
  const items: Row[] = [];
  const financialHeads = await publicFinancialHeads(deps.db, actor, page.filter(r => r.kind === "financial_report").map(r => r.id));
  for (const row of page) {
    const financial = row.kind === "financial_report", head = financialHeads.find(h => h.publication_id === row.id);
    const scope = await publicationScope(deps.db, row.id),
      resource = {
        publicationAccess: {
          buildingIds: scope.map((s) => s.building_id),
          isTest: row.is_test,
          financial, owner: !!head,
          published: financial ? !!head : row.state === "published",
          member: !financial && await audienceMember(deps.db, actor, scope),
        },
      };
    if (can(actor, "publication.read", resource).allow) {
      const internal = can(actor, "publication.read", { publicationAccess: { ...resource.publicationAccess, published: false, owner: false } }).allow;
      if (financial && !internal) {
        if (head) items.push({ id: row.id, kind: row.kind, state: "published", title: head.title, body: head.body,
          published_at: head.published_at, version: head.version, financial_version_id: head.id, building_ids: head.building_ids, needs_fix: head.needs_fix, can_manage: false });
        continue;
      }
      items.push({
        id: row.id,
        title: row.title,
        published_at: row.published_at,
        ...(internal && { author_name: row.author_name }),
        kind: row.kind,
        state: row.state,
        version: row.version,
        body: row.body,
        building_ids: scope.map((s) => s.building_id),
        planned_start: row.planned_start,
        planned_end: row.planned_end,
        restored_at: row.restored_at,
        can_manage: can(actor, "publication.manage", resource).allow,
      });
    }
  }
  return { items, next_offset };
}
export async function getPublication(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
) {
  const { row, scope, resource } = await requirePublication(deps.db, actor, id);
  if (row.kind === "financial_report") {
    const archive = await financialArchive(deps.db, actor, id);
    const internal = can(actor, "publication.read", { publicationAccess: { ...resource.publicationAccess!, published: false, owner: false } }).allow;
    if (internal) return { ...row, building_ids: scope.map(s => s.building_id), financial_versions: archive,
      can_manage: can(actor, "publication.manage", resource).allow, can_approve: can(actor, "publication.approve", resource).allow };
    const current = archive.find(v => v.published_at);
    if (!current) throw new ApiError("NOT_FOUND");
    return { id: row.id, kind: row.kind, state: "published", title: current.title, body: current.body,
      published_at: current.published_at, version: current.version, financial_version_id: current.id, building_ids: current.building_ids,
      needs_fix: current.needs_fix, financial_versions: archive, can_manage: false, can_approve: false };
  }
  const files = await deps.db.query(
    "select a.id,a.filename,a.mime from publication_attachment p join attachment a on a.id=p.attachment_id where p.publication_id=$1",
    [id],
  );
  if (can(actor, "publication.manage", resource).allow) {
    return {
      ...row,
      can_delete: isDeletableDraft(row),
      ...await publicationDocumentSelection(deps.db, actor, id),
      available_files: row.common_work_id
        ? await deps.db.query(
          "select a.id,a.filename from attachment a join task t on t.id=a.task_id where t.common_work_id=$1 and t.state='accepted_admin' and a.task_report_id=(select r.id from task_report r where r.task_id=t.id order by r.version desc limit 1) and a.status='complete' and (a.mime like 'image/%' or a.mime like 'video/%')",
          [row.common_work_id],
        )
        : [],
      files,
      building_ids: scope.map((s) => s.building_id),
      history: await deps.db.query(
        "select * from publication_log where publication_id=$1 order by id",
        [id],
      ),
    };
  }
  return {
    id: row.id,
    title: row.title,
    published_at: row.published_at,
    body: row.body,
    kind: row.kind,
    state: row.state,
    files,
    building_ids: scope.map((s) => s.building_id),
    planned_start: row.planned_start,
    planned_end: row.planned_end,
    restored_at: row.restored_at,
  };
}

export async function getOutageUpdates(deps: RegistryDeps, actor: Actor, id: string, cursor: string | null) {
  if (!isUuid(id)) throw new ApiError("NOT_FOUND");
  const { row } = await requirePublication(deps.db, actor, id);
  if (row.kind !== "outage" || row.state !== "published") throw new ApiError("NOT_FOUND");
  return listPublicAlertUpdates(deps.db, actor, { kind: "outage", id }, cursor);
}
