import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, ClipboardList, FileText, History, MessageSquareText, Undo2 } from "lucide-react";
import { taskStateText } from "../../../core/src/locales/tasks";
import { Alert, Descriptions, Typography } from "../display-ui";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { formatDateTime } from "../lib/format-date";
import { SavedFileGallery, type SavedFile } from "./publication-report-files";

type Row = Record<string, unknown>;
type DocumentRef = { document_id: string; document_version_id: string };
type RequestReference = { id: string; number: string };
export type StatusEntry = { key: string; at: unknown; status: string; reason?: string };
const milestoneIcons = {
  request: MessageSquareText,
  task: ClipboardList,
  report: FileText,
  rework: Undo2,
  accepted: CircleCheck,
  process: History,
};
export type Milestone = {
  key: string;
  kind: keyof typeof milestoneIcons;
  title: string;
  at: unknown;
  actor?: string;
  version?: string;
  detail?: string;
  description?: string;
  taskNumber?: string;
  taskReference?: RequestReference;
  extraFields?: { label: string; children: ReactNode }[];
  taskAssignee?: string;
  object?: string;
  dueAt?: string;
  requestAuthor?: string;
  requestReference?: RequestReference;
  limitations?: string;
  deadline?: unknown;
  files?: SavedFile[];
  documents?: DocumentRef[];
  performedAt?: unknown;
  evidence?: { requirement: string; detail: string }[];
};

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function timestamp(value: unknown) {
  const date = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(date) ? date : Infinity;
}

export function initialRequestMessage(request: Row) {
  const messages = (request.messages as Row[] | undefined) ?? [];
  return messages.find(item =>
    item.channel === "resident" && item.author_person_id === request.created_by &&
    (request.open_at ? item.created_at === request.open_at : item.text === request.description)
  );
}

export function requestCreation(request: Row, reference?: RequestReference, object?: string, dueAt?: string): Milestone {
  const initial = initialRequestMessage(request);
  const creator = request.created_by === request.author_person_id ? text(request.author_name) : undefined;
  const actor = text(initial?.author_name) ?? creator;
  const attachments = (request.attachments as (SavedFile & Row)[] | undefined) ?? [];
  return {
    key: "request-created",
    kind: "request",
    title: "Обращение сформировано",
    at: request.open_at ?? request.created_at,
    actor,
    description: text(request.description),
    object: text(request.place_label) ?? object,
    dueAt,
    requestAuthor: text(request.author_name) !== actor ? text(request.author_name) : undefined,
    requestReference: reference,
    files: initial && !initial.restricted_at
      ? attachments.filter(file => file.owner_type === "message" && file.owner_id === initial.id && file.status === "complete" && file.bucket === "resident")
      : [],
  };
}

function reportDetails(report?: Row) {
  const work = text(report?.performed_work);
  const result = text(report?.result);
  const attachments = report?.attachments as SavedFile[] | undefined;
  const files = new Map(attachments?.map(file => [file.id, file]));
  const evidence = ((report?.evidence as Row[] | undefined) ?? []).flatMap(item => {
    const requirement = text(item.requirementId);
    if (!requirement) return [];
    const ids = (item.attachmentIds as string[] | undefined) ?? [];
    const labels = ids.map(id => {
      const filename = files.get(id)?.filename ?? `Материал · ${requirement}`;
      if (!attachments) files.set(id, { id, filename, mime: "" });
      return filename;
    });
    return [{ requirement, detail: text(item.missingReason) ?? labels.join(", ") }];
  });
  return {
    detail: [work === result ? undefined : work, result].filter(Boolean).join("\n") || undefined,
    limitations: text(report?.limitations),
    performedAt: report?.performed_at,
    files: [...files.values()],
    evidence,
  };
}

async function eventDocuments(refs: DocumentRef[]) {
  const byDocument = new Map<string, Promise<{ title: string; versions: Row[] }>>();
  const files = await Promise.all(refs.map(async ref => {
    try {
      let response = byDocument.get(ref.document_id);
      if (!response) {
        response = apiFetch(`/v1/documents/${encodeURIComponent(ref.document_id)}`);
        byDocument.set(ref.document_id, response);
      }
      const doc = await response;
      const version = doc.versions.find(item => item.id === ref.document_version_id);
      if (!version) return [];
      const name = `${doc.title} · версия ${version.version}`;
      return [
        { id: version.attachment_id, filename: name },
        { id: version.signed_attachment_id, filename: `${name} · подписанный экземпляр` },
      ].flatMap(file => typeof file.id === "string" ? [{ ...file, id: file.id, mime: "" }] : []);
    } catch (error) {
      if (error instanceof ApiClientError && [403, 404].includes(error.status)) return [];
      throw error;
    }
  }));
  return [...new Map(files.flat().map(file => [file.id, file])).values()];
}

export function MilestoneCard({ item, anchor, actions }: { item: Milestone; anchor?: string; actions?: ReactNode }) {
  const [documentFiles, setDocumentFiles] = useState<SavedFile[]>([]);
  const [documentError, setDocumentError] = useState(false);
  const [fileError, setFileError] = useState(false);
  const documents = item.documents;
  useEffect(() => {
    if (!documents?.length) return;
    let active = true;
    setDocumentFiles([]);
    setDocumentError(false);
    void eventDocuments(documents).then(
      files => { if (active) setDocumentFiles(files); },
      () => { if (active) setDocumentError(true); },
    );
    return () => { active = false; };
  }, [documents]);
  const title = `${item.title}${item.version ? ` · версия ${item.version}` : ""}`;
  const Icon = milestoneIcons[item.kind];
  const fields = [];
  if (item.description) fields.push({
    label: item.kind === "request" ? "Описание обращения:" : "Описание задания:",
    children: <span className="whitespace-pre-wrap">{item.description}</span>,
  });
  if (item.taskReference) fields.push({
    label: "Задание:",
    children: <Typography.Link href={`/tasks?task=${encodeURIComponent(item.taskReference.id)}`}>{item.taskReference.number}</Typography.Link>,
  });
  else if (item.taskNumber) fields.push({ label: "Номер задания:", children: item.taskNumber });
  if (timestamp(item.performedAt) !== Infinity) fields.push({ label: "Работа выполнена:", children: `${formatDateTime(item.performedAt)} (Алматы)` });
  if (item.object) fields.push({ label: "Объект:", children: item.object });
  if (item.requestAuthor) fields.push({ label: "Инициатор обращения:", children: item.requestAuthor });
  if (item.taskAssignee) fields.push({ label: "Исполнитель:", children: item.taskAssignee });
  if (timestamp(item.dueAt) !== Infinity) fields.push({ label: "Выполнить до:", children: `${formatDateTime(item.dueAt)} (Алматы)` });
  if (item.requestReference) {
    const { id, number } = item.requestReference;
    fields.push({
      label: "Обращение:",
      children: <Typography.Link href={`/requests?request=${encodeURIComponent(id)}`}>{number}</Typography.Link>,
    });
  }
  fields.push(...(item.extraFields ?? []));
  return <li id={anchor} tabIndex={anchor ? -1 : undefined}
    className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-2">
    <span aria-hidden="true" className="mt-3 grid size-7 place-items-center rounded-md bg-muted text-muted-foreground">
      <Icon className="size-4" strokeWidth={1.75} />
    </span>
    <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      <div className="bg-muted px-4 py-3">
        <div className="text-sm font-medium">
          {timestamp(item.at) !== Infinity
            ? <time dateTime={String(item.at)}>{formatDateTime(item.at)} (Алматы)</time>
            : <span className="text-muted-foreground">Дата и время не указаны</span>}
        </div>
        <div className="mt-1 text-sm [overflow-wrap:anywhere]">
          <em className="text-muted-foreground">{item.actor ?? "Автор не указан"}</em>{": "}
          <h5 className="m-0 inline text-sm font-medium">{title}</h5>
        </div>
      </div>
      {(item.detail || fields.length > 0 || item.limitations || timestamp(item.deadline) !== Infinity || actions || !!item.evidence?.length ||
        !!item.files?.length || documentFiles.length > 0 || documentError || fileError) && (
        <div className="space-y-2 border-t border-border px-4 py-3">
          {item.detail && <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{item.detail}</p>}
          {fields.length > 0 && <Descriptions size="small" items={fields} />}
          {item.limitations && <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">Ограничения: {item.limitations}</p>}
          {timestamp(item.deadline) !== Infinity && <p className="m-0 text-muted-foreground">Срок исправления: {formatDateTime(item.deadline)} (Алматы)</p>}
          {!!item.evidence?.length && <Descriptions size="small" items={item.evidence.map(({ requirement, detail }) => ({
            label: requirement, children: detail,
          }))} />}
          <SavedFileGallery files={[...(item.files ?? []), ...documentFiles]} label={`Материалы · ${title}`}
            filePath={file => `/v1/files/${encodeURIComponent(file.id)}/url`} onError={() => setFileError(true)} />
          {documentError && <Alert type="error" message="Не удалось загрузить документы события" />}
          {fileError && <Alert type="error" message="Не удалось открыть вложение" />}
          {actions && <div className="pt-4">{actions}</div>}
        </div>
      )}
    </div>
  </li>;
}

type TaskTimelineInput = {
  task: {
    number: string;
    created_at?: string;
    creator_name?: string;
    due_at?: string;
    assignee_person_id?: string | null;
    assignee_name?: string | null;
  };
  description?: string;
  object?: string;
  log: Row[];
  reports: Row[];
};

export function taskTimeline({ task, description, object, log, reports }: TaskTimelineInput): (Milestone | StatusEntry)[] {
  const created = log.find(entry => entry.from_state === null);
  const snapshot = (created?.meta as { report?: Row } | undefined)?.report;
  const initialAssignee = snapshot?.assignee_person_id;
  const creation: Milestone = {
    key: "created", kind: "task", title: "Задание сформировано", at: task.created_at ?? created?.at,
    actor: text(created?.actor_name) ?? text(task.creator_name),
    description: text(description),
    taskNumber: task.number,
    taskAssignee: initialAssignee && initialAssignee === task.assignee_person_id ? text(task.assignee_name) : undefined,
    object,
    dueAt: text(snapshot?.due_at) ?? task.due_at,
  };
  const events: (Milestone | StatusEntry)[] = [];
  const byVersion = new Map(reports.map(report => [String(report.version), report]));
  const loggedReports = new Set<string>();

  log.forEach((entry, index) => {
    const meta = entry.meta as Row | undefined;
    const version = meta?.report_version == null ? undefined : String(meta.report_version);
    const event = { key: `log-${entry.id ?? index}`, at: entry.at, version, actor: text(entry.actor_name) };
    const report = version ? byVersion.get(version) : undefined;

    if (entry.to_state === "on_review" && version && report && !loggedReports.has(version)) {
      events.push({
        ...event, kind: "report", title: "Отчёт сформирован", actor: event.actor ?? text(report.author_name),
        ...reportDetails(report),
      });
      loggedReports.add(version);
    } else if (entry.to_state === "rework" && entry.from_state !== "rework") {
      events.push({
        ...event, kind: "rework", title: "Задание отправлено на доработку",
        detail: text(meta?.expected_result) ?? text(entry.reason),
        deadline: meta?.rework_due_at,
      });
    } else if (entry.to_state === "accepted_admin" && entry.from_state !== "accepted_admin") {
      events.push({
        ...event, kind: "accepted", title: "Отчёт принят", detail: text(entry.reason),
        documents: meta?.document_versions as DocumentRef[] | undefined,
      });
    }

    const state = text(entry.to_state);
    const reason = text(entry.reason);
    if (state && (entry.from_state !== state || reason)) {
      events.push({ key: `status-${event.key}`, at: entry.at, status: taskStateText(state, "ru"), reason });
    }
  });

  for (const report of reports) {
    const version = String(report.version);
    if (loggedReports.has(version)) continue;
    events.push({
      key: `report-${version}`, kind: "report", title: "Отчёт сформирован", version,
      at: report.created_at, actor: text(report.author_name), ...reportDetails(report),
    });
  }

  return [creation, ...events.sort((a, b) => timestamp(a.at) - timestamp(b.at))];
}

export function TimelineStatus({ item }: { item: StatusEntry }) {
  return <li className="pl-[3.25rem] pr-4 text-sm text-muted-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">
    {timestamp(item.at) !== Infinity && <>
      <time dateTime={String(item.at)}>{formatDateTime(item.at)}</time>{" — "}
    </>}
    {item.status}{item.reason ? `: ${item.reason}` : ""}
  </li>;
}

export function TaskMilestones({ linkedRequest, reviewActions, ...input }: TaskTimelineInput & {
  linkedRequest?: { data: Row; reference: RequestReference };
  reviewActions?: ReactNode;
}) {
  const ordered = taskTimeline({ ...input, object: linkedRequest ? undefined : input.object });
  if (linkedRequest) ordered.unshift(requestCreation(linkedRequest.data, linkedRequest.reference, input.object, input.task.due_at));
  return <section aria-label="Хронология задания" className="task-milestones">
    <h4 className="mb-3 text-sm font-semibold">Хронология задания</h4>
    <ol className="m-0 grid list-none gap-3 p-0">
      {ordered.reverse().map(item => {
        if ("status" in item) return <TimelineStatus key={item.key} item={item} />;
        const currentReport = item.kind === "report" && item.version === String(input.reports.at(-1)?.version);
        return <MilestoneCard key={item.key} item={item} anchor={currentReport ? "task-reports" : undefined}
          actions={currentReport ? reviewActions : undefined} />;
      })}
    </ol>
  </section>;
}
