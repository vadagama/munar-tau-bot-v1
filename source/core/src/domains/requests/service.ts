import { requestRegisteredNotice, requestStatusNotice } from "./notices.ts";
import type { Actor } from "../../pdp/types.ts";
import { ApiError } from "../../errors/api.ts";
import type { DbExecutor } from "../../db/client.ts";
import type { RegistryDeps } from "../registry/service.ts";
import { invalid, type Row } from "../registry/validation.ts";
import { isManager, type RequestRow, requireRequest, validateLocation } from "./access.ts";
import { checkVersion } from "./fsm.ts";
import { content } from "../../validation.ts";
import { idempotent } from "../../db/idempotency.ts";
import { log, event, inform, informManagers, register } from "./lifecycle.ts";

function choice(value: unknown, allowed: string[], fallback: string): string {
  const v = value ?? fallback;
  if (typeof v !== "string" || !allowed.includes(v)) {
    invalid("Недопустимое значение");
  }
  return v;
}
async function category(exec: DbExecutor, id: unknown): Promise<string | null> {
  if (!id) return null;
  if (
    typeof id !== "string" ||
    !(await exec.query(
      "select id from request_category where id=$1 and active",
      [id],
    )).length
  ) invalid("Категория недоступна");
  return id;
}
export async function createRequest(
  deps: RegistryDeps,
  actor: Actor,
  input: Row,
  key?: string,
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    const operation = async () => {
      const authorId = typeof input.author_person_id === "string"
        ? input.author_person_id
        : actor.person.id;
      const location = await validateLocation(exec, actor, authorId, input);
      if (authorId !== actor.person.id) {
        const fake = {
          id: "",
          author_person_id: authorId,
          building_id: location.buildingId,
          state: "new",
          is_test: actor.person.isTest,
          premises_id: location.premisesId,
          complaint_subject_person_id: null,
        } as RequestRow;
        if (
          !await isManager(exec, actor, fake) ||
          !["phone", "personal", "whatsapp"].includes(String(input.source))
        ) {
          throw new ApiError(
            "FORBIDDEN",
            "Внешнее обращение создаёт администратор с указанием источника",
          );
        }
      }
      const draft = input.as_draft === true;
      if (draft && authorId !== actor.person.id) {
        invalid("Черновик сохраняет только автор");
      }
      const subject = typeof input.complaint_subject_person_id === "string"
        ? input.complaint_subject_person_id
        : null;
      const kind = choice(
        input.kind,
        ["request", "question", "complaint", "emergency"],
        "request",
      );
      if (subject && kind !== "complaint") {
        invalid("Адресат конфликта указывается для жалобы");
      }
      let complaintRoute = "administrator";
      if (subject) {
        const staff = await exec.query<{ role: string }>(
          `select a.role from staff_assignment a join person n on n.id=a.person_id where a.person_id=$1 and n.is_test=$2 and a.status='active' and (a.valid_from is null or a.valid_from<=now()) and (a.valid_until is null or a.valid_until>now())`,
          [subject, actor.person.isTest],
        );
        if (!staff.length) {
          invalid(
            "Укажите действующего сотрудника, на которого подаётся жалоба",
          );
        }
        if (staff.some((a) => ["administrator", "deputy"].includes(a.role))) {
          complaintRoute = "chairman";
        }
      }
      const fromDraft = input.expected_draft_version !== undefined &&
        input.expected_draft_version !== null;
      let id: string = crypto.randomUUID();
      if (fromDraft) {
        if (authorId !== actor.person.id) throw new ApiError("FORBIDDEN");
        const [existing] = await exec.query<RequestRow>(
          "select * from request where author_person_id=$1 and state='draft' for update",
          [authorId],
        );
        if (!existing) {
          throw new ApiError("NOT_FOUND", "Черновик уже отправлен или удалён");
        }
        checkVersion(existing.version, input.expected_draft_version);
        id = existing.id;
      }
      if (input.attachments !== undefined) {
        if (
          !Array.isArray(input.attachments) || input.attachments.length > 10 ||
          input.attachments.some((x) => typeof x !== "string")
        ) invalid("Некорректные вложения");
        if (input.attachments.length) {
          if (!fromDraft) {
            invalid("Загрузите вложения в личный черновик до отправки");
          }
          const available = await exec.query(
            "select id from attachment where id=any($1::uuid[]) and request_id=$2 and bucket='resident' and uploaded_by=$3",
            [input.attachments, id, actor.person.id],
          );
          if (available.length !== new Set(input.attachments).size) {
            throw new ApiError("FORBIDDEN");
          }
        }
      }
      const [row] = await exec.query<RequestRow>(
        fromDraft
          ? `update request set author_person_id=$2,created_by=$3,description=$4,kind=$5,urgency=$6,category_id=$7,premises_id=$8,building_id=$9,location_text=$10,source=$11,is_test=$12,complaint_subject_person_id=$13,version=version+1,updated_at=now() where id=$1 returning *`
          : `insert into request(id,author_person_id,created_by,description,kind,urgency,category_id,premises_id,building_id,location_text,source,is_test,complaint_subject_person_id)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,
        [
          id,
          authorId,
          actor.person.id,
          content(input.text, "описание"),
          kind,
          // Экстренная ситуация: срочность «Высокая» по умолчанию (25.10.2026);
          // явно переданная клиентом срочность сохраняется.
          choice(
            input.urgency,
            ["low", "normal", "high", "critical"],
            kind === "emergency" ? "high" : "normal",
          ),
          await category(exec, input.category_id),
          location.premisesId,
          location.buildingId,
          input.location_text ?? null,
          choice(input.source, [
            "bot",
            "admin",
            "web",
            "phone",
            "personal",
            "whatsapp",
          ], "web"),
          actor.person.isTest,
          subject,
        ],
      );
      await exec.query("update request set complaint_route=$2 where id=$1", [
        id,
        complaintRoute,
      ]);
      row!.complaint_route = complaintRoute;
      if (draft) return row!;
      const next = await register(
        exec,
        row!,
        Array.isArray(input.attachments)
          ? input.attachments as string[]
          : undefined,
      );
      await log(deps, exec, actor, next, "created", null);
      await event(exec, next, "request.created");
      await inform(
        exec,
        next,
        requestRegisteredNotice(next),
        `${id}:created`,
        false,
        false,
        // Регистрацию житель видит в сценарии мастера; асинхронный дубль
        // подавляется. Внешнее обращение сотрудника не затрагивается: актор
        // не входит в собранный список адресатов.
        actor.person.id,
      );
      await informManagers(
        exec,
        next,
        requestStatusNotice(next),
        `${id}:queue`,
      );
      return next;
    };
    const preparing = input.as_draft === true;
    if (preparing && (input.source !== "web" || !key)) return operation();
    return idempotent(exec, actor, preparing ? "requests.prepare" : "requests", key, input, operation, (response) =>
      requireRequest(exec, actor, String(response.id)));
  });
}
export async function editRequest(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
  input: Row,
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    const row = await requireRequest(exec, actor, id, "request.read", true);
    checkVersion(row.version, input.expected_version);
    if (row.state === "draft") {
      if (row.author_person_id !== actor.person.id) {
        throw new ApiError("FORBIDDEN");
      }
      const loc = await validateLocation(exec, actor, actor.person.id, input);
      const nextKind = choice(
        input.kind,
        ["request", "question", "complaint", "emergency"],
        row.kind,
      );
      const [next] = await exec.query<RequestRow>(
        "update request set description=$2,premises_id=$3,building_id=$4,location_text=$5,kind=$6,urgency=$7,version=version+1,updated_at=now() where id=$1 returning *",
        [
          id,
          content(input.text, "описание"),
          loc.premisesId,
          loc.buildingId,
          input.location_text ?? null,
          nextKind,
          choice(
            input.urgency,
            ["low", "normal", "high", "critical"],
            nextKind === "emergency" ? "high" : String(row.urgency ?? "normal"),
          ),
        ],
      );
      return next!;
    }
    await requireRequest(exec, actor, id, "request.manage");
    const loc =
      input.premises_id !== undefined || input.building_id !== undefined
        ? await validateLocation(exec, actor, row.author_person_id, input)
        : { premisesId: row.premises_id, buildingId: row.building_id };
    let assigned = row.assigned_admin_person_id ?? null;
    if (
      input.location_text !== undefined &&
      input.location_text !== row.location_text
    ) content(input.reason, "причину изменения места");
    if (
      loc.buildingId !== row.building_id || loc.premisesId !== row.premises_id
    ) {
      content(input.reason, "причину изменения места");
      const target = {
        ...row,
        building_id: loc.buildingId,
        premises_id: loc.premisesId,
      };
      if (!await isManager(exec, actor, target)) {
        throw new ApiError("FORBIDDEN");
      }
      await exec.query(
        "update request_participant set revoked_at=now() where request_id=$1 and role='participant' and revoked_at is null",
        [id],
      );
      assigned = input.assigned_admin_person_id ?? assigned;
      if (assigned) {
        const eligible = await exec.query(
          `select 1 from staff_assignment a join person n on n.id=a.person_id where a.person_id=$1 and n.is_test=$2 and n.status='active' and a.status='active' and a.person_id is distinct from $3::uuid and (a.valid_from is null or a.valid_from<=now()) and (a.valid_until is null or a.valid_until>now()) and (a.role in ('chairman','root_admin') or ($4<>'chairman' and a.role in ('administrator','deputy')))`,
          [
            assigned,
            row.is_test,
            row.complaint_subject_person_id,
            row.complaint_route,
          ],
        );
        if (!eligible.length) {
          invalid("Укажите сопровождающего с полномочиями для нового места");
        }
      }
    }
    const [next] = await exec.query<RequestRow>(
      "update request set kind=$2,urgency=$3,category_id=$4,premises_id=$5,building_id=$6,location_text=$7,assigned_admin_person_id=$8,version=version+1,updated_at=now() where id=$1 returning *",
      [
        id,
        choice(input.kind, ["request", "question", "complaint", "emergency"], row.kind),
        choice(
          input.urgency,
          ["low", "normal", "high", "critical"],
          String(row.urgency),
        ),
        input.category_id === undefined
          ? row.category_id
          : await category(exec, input.category_id),
        loc.premisesId,
        loc.buildingId,
        input.location_text ?? row.location_text,
        assigned,
      ],
    );
    const fields = [
      "kind",
      "category_id",
      "urgency",
      "premises_id",
      "building_id",
      "location_text",
      "assigned_admin_person_id",
    ];
    await log(
      deps,
      exec,
      actor,
      next!,
      "classified",
      row.state,
      typeof input.reason === "string" ? content(input.reason) : null,
      {
        before: Object.fromEntries(fields.map((k) => [k, row[k]])),
        after: Object.fromEntries(fields.map((k) => [k, next![k]])),
      },
    );
    return next!;
  });
}
export async function deleteDraft(
  deps: RegistryDeps,
  actor: Actor,
  id: string,
): Promise<Row> {
  return deps.db.transaction(async (exec) => {
    const row = await requireRequest(exec, actor, id, "request.read", true);
    if (row.author_person_id !== actor.person.id) {
      throw new ApiError("FORBIDDEN");
    }
    if (row.state !== "draft") throw new ApiError("INVALID_TRANSITION");
    // Сохранённые файлы не публикуются; очистка Storage — отдельный retention-контур.
    await exec.query(
      "delete from request_upload_job where attachment_id in (select id from attachment where request_id=$1)",
      [id],
    );
    await exec.query("delete from attachment where request_id=$1", [id]);
    await exec.query("delete from request where id=$1", [id]);
    return { deleted: true };
  });
}

// Совместимость с прежними импортами. Внутри ядра используем модули напрямую.
export { content } from "../../validation.ts";
export { canonical, idempotent } from "../../db/idempotency.ts";

export { inform, informManagers } from "./lifecycle.ts";

export { listRequests, getRequest } from "./queries.ts";

export { transitionRequest, askTaskClarification, transitionRequestInTransaction } from "./transitions.ts";
