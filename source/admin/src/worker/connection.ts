import type { WorkerConnection, WorkAction } from "../../../../prototypes/worker-prototype/connection";
import { attachmentKind, type MediaItem } from "../../../../prototypes/worker-prototype/media-gallery";
import {
  localStamp, readWorkerLocal, reportEvents, writeWorkerLocal, type Report, type Status, type Task, type Workspace,
} from "../../../../prototypes/worker-prototype/model";
import type { RequestDetails } from "../../../../prototypes/worker-prototype/task-request";
import { TASK_ACTION_TEXT } from "../../../core/src/locales/tasks";
import { ApiClientError, apiFetch, type ApiRequest } from "../lib/api";
import type { CabinetIdentity } from "../lib/identity";

type StoredFile = { id: string; filename: string; mime: string; status?: string; owner_type?: string; owner_id?: string; bucket?: string };
type ApiReport = {
  performed_at: string; created_at: string; performed_work?: string; result?: string; limitations?: string; attachments?: StoredFile[];
};
type ApiLog = {
  id: string | number; at: string; actor_person_id: string; reason?: string;
  meta?: { action?: string; expected_result?: string; description?: string; visit_id?: string };
};
type ApiVisit = { id: string; version: number; status: string; interval_start: string; interval_end: string; note?: string };
type ApiTask = {
  id: string; number: string; state: string; title: string; instruction: string; version: number;
  assignee_person_id?: string;
  due_at?: string; work_place?: string; access_required?: boolean; overdue_at?: string; urgent?: boolean;
  can_execute?: boolean; can_ask_clarification?: boolean; start_conditions?: Record<string, unknown>;
  required_evidence?: Task["requiredEvidence"]; linked_request?: { id: string }; request_id?: string;
  visits?: ApiVisit[]; log?: ApiLog[]; reports?: ApiReport[];
};

const states: Record<string, Status> = {
  awaiting_acceptance: "awaiting", accepted: "accepted", in_progress: "working", rework: "rework",
  suspended: "suspended", on_review: "review", accepted_admin: "done", canceled: "canceled", created: "awaiting",
};
const eventTitles: Record<string, string> = {
  assigned: "Назначено администратором", assign: "Назначено администратором", accept: "Назначение принято",
  start: "Работа начата", report: reportEvents.sent, approve: reportEvents.approved, return: reportEvents.returned,
  visit_confirm: "Визит согласован", confirm: "Визит согласован",
  visit_no_access: "Зафиксировано отсутствие доступа", no_access: "Зафиксировано отсутствие доступа",
  request_pause: "Запрошена приостановка", suspend: "Задание приостановлено", resume: "Задание возобновлено",
  found_problem: "Сообщение о проблеме передано", ask_clarification: "Запрошено уточнение",
};
const incoming = new Set(["assigned", "assign", "return", "approve", "suspend", "resume", "cancel", "visit_confirm", "confirm"]);
const stamp = (value: string) => localStamp(new Date(value));
const iso = (value: string) => new Date(value + "+05:00").toISOString();
const required = (task: Task) => task.requiredEvidence ?? [];

function titleFor(event: ApiLog) {
  const action = event.meta?.action ?? "";
  return eventTitles[action] ?? TASK_ACTION_TEXT[action] ?? "Задание обновлено";
}

function reportFrom(row: ApiReport): Report {
  return {
    finished: stamp(row.performed_at), result: row.result ?? "", files: [],
    ...(row.performed_work && row.performed_work !== row.result ? { volume: row.performed_work } : {}),
  };
}

function taskFrom(row: ApiTask, place: string, draft?: Report): Task {
  const due = row.due_at ? stamp(row.due_at) : "";
  const history = [...(row.log ?? [])].reverse();
  const visit = row.visits?.slice().reverse().find(item => item.status === "confirmed" || item.status === "proposed");
  const denied = visit && row.log?.some(event => event.meta?.visit_id === visit.id &&
    (event.meta.action === "no_access" || event.meta.action === "visit_no_access"));
  const returned = history.find(event => event.meta?.action === "return");
  const pauseLog = history.find(event => ["request_pause", "suspend", "resume", "report"].includes(event.meta?.action ?? ""));
  return {
    id: row.id, number: row.number, title: row.title, instruction: row.instruction, address: place, version: row.version,
    status: states[row.state] ?? "canceled", day: due.slice(0, 10), time: due.slice(11),
    urgent: row.urgent ?? !!row.overdue_at,
    canExecute: row.can_execute === true, canAsk: row.can_ask_clarification === true,
    visitRequired: row.access_required, requiredEvidence: row.required_evidence ?? [],
    photoRequired: row.required_evidence?.some(item => item.required && item.kind === "photo"),
    pauseRequested: pauseLog?.meta?.action === "request_pause",
    blocker: row.start_conditions && Object.keys(row.start_conditions).length ? "Условия старта ещё не проверены." : undefined,
    remarks: returned?.meta?.expected_result ?? returned?.reason,
    draft, reports: (row.reports ?? []).map(reportFrom),
    history: history.map(event => ({
      title: titleFor(event), at: stamp(event.at), text: event.reason ?? event.meta?.description,
    })),
    visit: visit ? {
      id: visit.id, version: visit.version, day: stamp(visit.interval_start).slice(0, 10),
      start: stamp(visit.interval_start).slice(11), end: stamp(visit.interval_end).slice(11),
      state: denied ? "no-access" : visit.status === "confirmed" ? "confirmed" : "proposed", note: visit.note,
    } : undefined,
  };
}

async function mediaFiles(files: StoredFile[] = []): Promise<MediaItem[]> {
  const media = await Promise.all(files.map(async file => {
    try {
      const refreshSrc = () => apiFetch<{ url: string }>(`/v1/files/${file.id}/url`).then(data => data.url);
      return { id: file.id, title: file.filename, kind: attachmentKind({ name: file.filename, type: file.mime }),
        src: await refreshSrc(), refreshSrc };
    } catch (error) {
      if (error instanceof ApiClientError && [403, 404].includes(error.status)) return undefined;
      throw error;
    }
  }));
  return media.filter(item => item !== undefined);
}

async function linkedRequest(id: string): Promise<RequestDetails | undefined> {
  try {
    const row = await apiFetch<{
      number: string; description: string; author_name?: string; author_person_id: string; place_label?: string; source?: string;
      messages?: { id: string; author_person_id: string; channel: string; restricted_at: string | null }[];
      attachments?: StoredFile[];
    }>(`/v1/requests/${id}`);
    const initial = row.messages?.find(message => message.author_person_id === row.author_person_id && message.channel === "resident" && !message.restricted_at);
    const files = row.attachments?.filter(file => file.status === "complete" && file.bucket === "resident" &&
      (file.owner_type === "request" || (initial && file.owner_type === "message" && file.owner_id === initial.id)));
    return {
      number: row.number, description: row.description,
      source: row.source === "bot" ? "Бот жителей" : undefined,
      author: row.author_name ? { name: row.author_name, premises: row.place_label } : undefined,
      materials: await mediaFiles(files),
    };
  } catch (error) {
    if (error instanceof ApiClientError && [403, 404].includes(error.status)) return undefined;
    throw error;
  }
}

type PendingUpload = { id: string; complete?: boolean };

export function connectWorker(identity: CabinetIdentity): WorkerConnection {
  const prefix = `worker:${identity.id}:`;
  let read = new Set<string>();
  let places = new Map<string, string>();
  const mutationKeys = new Map<string, string>();
  const pending = new Map<string, PendingUpload>();
  const photos = new WeakMap<File, string>();
  const draftKey = (id: string) => prefix + "draft:" + id;
  const uploadsKey = (id: string) => prefix + "uploads:" + id;

  async function mutation(path: string, body: object, method: ApiRequest["method"] = "POST") {
    const intent = JSON.stringify([path, method, body]);
    const key = mutationKeys.get(intent) ?? crypto.randomUUID();
    mutationKeys.set(intent, key);
    await apiFetch(path, { method, body, idempotencyKey: key });
    mutationKeys.delete(intent);
  }

  async function upload(taskId: string, clientId: string, file: File) {
    const key = taskId + ":" + clientId;
    let job = pending.get(key);
    if (!job) {
      const cached = await readWorkerLocal<Record<string, PendingUpload>>(uploadsKey(taskId));
      job = cached?.[clientId];
    }
    async function record(next: PendingUpload) {
      pending.set(key, next);
      const snapshot = await readWorkerLocal<Record<string, PendingUpload>>(uploadsKey(taskId)) ?? {};
      await writeWorkerLocal(uploadsKey(taskId), { ...snapshot, [clientId]: next });
    }
    if (job?.complete) return job.id;
    if (job) {
      try {
        await apiFetch(`/v1/files/${job.id}/complete`, { method: "POST" });
        await record({ ...job, complete: true });
        return job.id;
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status >= 500) throw error;
        await apiFetch(`/v1/files/${job.id}/retry`, { method: "POST" });
      }
    } else {
      const data = await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", {
        method: "POST", body: { owner_type: "task", owner_id: taskId, filename: file.name, size: file.size, mime: file.type },
      });
      job = { id: data.attachment_id };
      await record(job);
    }
    await apiFetch(`/v1/files/${job.id}/upload`, { method: "POST", file });
    await apiFetch(`/v1/files/${job.id}/complete`, { method: "POST" });
    await record({ ...job, complete: true });
    return job.id;
  }

  async function load(): Promise<Workspace> {
    let rows: ApiTask[];
    try {
      rows = (await apiFetch<{ items: ApiTask[] }>("/v1/tasks/mine/workspace")).items;
    } catch (error) {
      if (!(error instanceof ApiClientError) || error.status !== 404) throw error;
      const list = (await apiFetch<{ items: ApiTask[] }>("/v1/tasks", { query: { mine: "1" } })).items;
      rows = [];
      for (let i = 0; i < list.length; i += 6) {
        rows.push(...await Promise.all(list.slice(i, i + 6).map(task => apiFetch<ApiTask>(`/v1/tasks/${task.id}`))));
      }
    }
    places = new Map(rows.map(row => [row.id, row.work_place ?? ""]));
    read = new Set(await readWorkerLocal<string[]>(prefix + "read") ?? []);
    return {
      tasks: rows.map(row => taskFrom(row, row.work_place ?? "")),
      notices: rows.flatMap(row => (row.log ?? []).filter(event =>
        event.actor_person_id !== identity.id && incoming.has(event.meta?.action ?? "")
      ).map(event => ({
        id: String(event.id), taskId: row.id, title: titleFor(event), at: stamp(event.at), read: read.has(String(event.id)),
      }))).sort((a, b) => b.at.localeCompare(a.at)),
    };
  }

  async function task(id: string): Promise<Task> {
    const row = await apiFetch<ApiTask>(`/v1/tasks/${id}`);
    if (row.assignee_person_id !== identity.id) throw new Error("Задание больше не назначено вам.");
    const sourceId = row.linked_request?.id ?? row.request_id;
    const [draft, request, reports] = await Promise.all([
      readWorkerLocal<Report>(draftKey(id)),
      sourceId ? linkedRequest(sourceId) : undefined,
      Promise.all((row.reports ?? []).map(async report => ({ ...reportFrom(report), savedFiles: await mediaFiles(report.attachments) }))),
    ]);
    return { ...taskFrom(row, request?.author?.premises ?? places.get(id) ?? "", draft), request, reports };
  }

  async function act(task: Task, action: WorkAction, values: Record<string, string>, files: File[] = []) {
    const base = `/v1/tasks/${task.id}`;
    switch (action) {
      case "question": return mutation(base + "/clarifications", { question: values.note });
      case "visit": return mutation("/v1/visits", { task_id: task.id, expected_version: task.version,
        interval_start: iso(values.day + "T" + values.start), interval_end: iso(values.day + "T" + values.end), note: values.note });
      case "no-access":
        if (!task.visit?.id) throw new Error("Согласованный визит не найден.");
        return mutation(`/v1/visits/${task.visit.id}`, { action: "no_access", version: task.visit.version,
          reason: values.note, contact_attempts: values.contact, occurred_at: iso(values.occurred ?? "") }, "PATCH");
      case "problem": {
        if (files.length === 0) throw new Error("Приложите фотографии проблемы.");
        const ids: string[] = [];
        for (const file of files) {
          const id = photos.get(file) ?? crypto.randomUUID();
          photos.set(file, id);
          ids.push(await upload(task.id, id, file));
        }
        return mutation(base + "/problems", { location: values["problem-place"], description: values.note, attachment_ids: ids });
      }
      case "pause": return mutation(base + "/transitions", {
        action: "request_pause", version: task.version, reason: [values.note, values.next, values.day].filter(Boolean).join("\n"),
      });
      default: return mutation(base + "/transitions", { action, version: task.version, ...(action === "decline" ? { reason: values.note } : {}) });
    }
  }

  async function submit(task: Task, report: Report) {
    const available = [...report.files];
    const assignments = [...required(task)].sort((a, b) =>
      Number(b.required) - Number(a.required) || Number(b.kind === "photo") - Number(a.kind === "photo")
    ).map(requirement => {
      const index = available.findIndex(item => requirement.kind !== "photo" || attachmentKind(item.file) === "photo");
      const item = index === -1 ? undefined : available.splice(index, 1)[0];
      if (requirement.required && !item) throw new Error(requirement.kind === "photo"
        ? "Приложите обязательные фотографии результата." : "Приложите обязательные материалы к отчёту.");
      return { requirement, item };
    });
    const ids = new Map<string, string>();
    for (const item of report.files) ids.set(item.id, await upload(task.id, item.id, item.file));
    await mutation(`/v1/tasks/${task.id}/reports`, {
      version: task.version, performed_work: report.result, performed_at: iso(report.finished), result: report.result, limitations: "",
      evidence: assignments.map(({ requirement, item }) => ({ requirement_id: requirement.id, attachment_ids: item ? [ids.get(item.id)] : [] })),
      additional_attachment_ids: available.map(item => ids.get(item.id)),
    });
  }

  return {
    fullName: identity.fullName, load, task, act, submit,
    saveDraft: (id, draft) => writeWorkerLocal(draftKey(id), draft),
    markRead: workspace => {
      for (const item of workspace.notices) if (item.read && item.id) read.add(item.id);
      void writeWorkerLocal(prefix + "read", [...read]).catch(() => undefined);
    },
  };
}
