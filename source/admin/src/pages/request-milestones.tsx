import { RequestTaskReview } from "./request-task-review";
import { requestStateText } from "../../../core/src/locales/requests";
import { taskStateText } from "../../../core/src/locales/tasks";
import type { RelatedTask } from "./open-tasks-notice";
import type { SavedFile } from "./publication-report-files";
import { taskInstruction } from "./task-instruction";
import {
  initialRequestMessage, MilestoneCard, requestCreation, taskTimeline, text, TimelineStatus, timestamp,
  type Milestone, type StatusEntry,
} from "./task-milestones";

type Row = Record<string, unknown>;
type TimelineTask = RelatedTask & Parameters<typeof taskTimeline>[0]["task"] & {
  log?: Row[];
};
type Entry = Milestone | StatusEntry;

const requestActions: Record<string, [Milestone["kind"], string]> = {
  start_review: ["process", "Обращение принято на рассмотрение"],
  ask_clarification: ["request", "Запрошено уточнение"],
  answer_clarification: ["request", "Получен ответ на уточнение"],
  resolve_clarification: ["accepted", "Уточнение снято"],
  start_work: ["task", "Работа по обращению начата"],
  hold: ["process", "Обращение отложено"],
  resume: ["process", "Работа по обращению возобновлена"],
  submit_result: ["report", "Отправлен итоговый ответ"],
  confirm_result: ["accepted", "Результат подтверждён"],
  return_result: ["rework", "Результат возвращён на доработку"],
  admin_close: ["accepted", "Обращение закрыто после проверки"],
  withdraw_report: ["rework", "Итоговый ответ отозван"],
  reopen: ["rework", "Обращение открыто повторно"],
  plan_rework: ["task", "Начата доработка обращения"],
  cancel_request: ["process", "Отмена обращения"],
  approve_cancel: ["accepted", "Отмена согласована"],
  reject_cancel: ["process", "Отмена не согласована"],
  reject: ["process", "Обращение отклонено"],
  appeal_reject: ["request", "Получено оспаривание отказа"],
  uphold_appeal: ["accepted", "Оспаривание удовлетворено"],
  classified: ["process", "Исправлено место или классификация"],
  "incident.result_pending": ["process", "Результат общей аварии требует проверки"],
};

const actionsWithMessage = new Set(["ask_clarification", "answer_clarification", "submit_result", "start_work", "plan_rework", "reject"]);

function confirmationDetails(payload?: Row): Milestone["extraFields"] {
  return ((payload?.task_results as Row[] | undefined) ?? []).map(result => ({
    label: `${result.task_number} · отчёт ${result.report_version}:`,
    children: [...new Set([text(result.performed_work), text(result.result), text(result.limitations)].filter(Boolean))].join("\n"),
  }));
}

function requestEvents(request: Row, manage: boolean, tasks: TimelineTask[]): Entry[] {
  const messages = ((request.messages as Row[] | undefined) ?? []).filter(message =>
    manage || (message.channel === "resident" && !message.restricted_at));
  const consumed = new Set([initialRequestMessage(request)?.id]);
  const filesByMessage = new Map<unknown, SavedFile[]>();
  for (const file of (request.attachments as (SavedFile & Row)[] | undefined) ?? []) {
    if (file.owner_type !== "message" || file.status !== "complete") continue;
    const files = filesByMessage.get(file.owner_id) ?? [];
    files.push(file);
    filesByMessage.set(file.owner_id, files);
  }
  const files = (message?: Row) => !message || message.restricted_at ? undefined : filesByMessage.get(message.id);
  const actorNames = new Map(messages.map(message => [message.author_person_id, text(message.author_name)]));
  const events: Entry[] = [];
  const confirmation = request.confirmation as Row | undefined;
  const confirmationPayload = confirmation?.payload as Row | undefined;
  const confirmationAt = timestamp(confirmation?.sent_at);
  const chosenReport = (id: unknown) => {
    if (!manage || typeof id !== "string") return;
    for (const task of tasks) {
      const report = task.reports?.find(item => item.id === id);
      if (report) return {
        label: `${task.number} · отчёт версии ${report.version}`,
        photos: report.attachments?.filter(file => file.mime.startsWith("image/")) ?? [],
      };
    }
  };
  let shownConfirmation = false;
  for (const [index, log] of ((request.log as Row[] | undefined) ?? []).entries()) {
    const key = `request-log-${log.id ?? index}`;
    const meta = log.meta as Row | undefined;
    const action = text(meta?.action);
    const payload = meta?.payload as Row | undefined;
    const state = text(log.to_state);
    const reason = text(log.reason);
    const eventAction = action && requestActions[action];
    if (eventAction || (action && !["created", "submitted"].includes(action))) {
      const [kind, title] = eventAction || ["process", "Обращение обновлено"] as const;
      const at = timestamp(log.at);
      const linkedMessage = action && actionsWithMessage.has(action) && messages.find(message =>
        !consumed.has(message.id) && message.channel === "resident" &&
        (payload?.existing_message_id ? message.id === payload.existing_message_id
          : at !== Infinity && timestamp(message.created_at) === at && message.author_person_id === log.actor_person_id));
      const message = linkedMessage || undefined;
      if (message) consumed.add(message.id);
      const currentConfirmation = action === "submit_result" && at !== Infinity && at === confirmationAt;
      const selected = action === "submit_result" && !message?.restricted_at
        ? chosenReport(currentConfirmation ? confirmationPayload?.selected_task_report_id : (payload?.confirmation_payload as Row | undefined)?.selected_task_report_id)
        : undefined;
      shownConfirmation ||= currentConfirmation;
      const hasMessage = !!action && actionsWithMessage.has(action);
      events.push({
        key, at: log.at, kind, title,
        actor: text(log.actor_name) ?? text(message?.author_name) ?? actorNames.get(log.actor_person_id),
        detail: message?.restricted_at ? "Сообщение скрыто" : text(message?.text) ?? (hasMessage ? undefined : reason),
        version: currentConfirmation ? text(String(confirmation?.version ?? request.confirmation_version ?? "")) : undefined,
        files: [...(files(message) ?? []), ...(selected?.photos ?? [])],
        extraFields: [
          ...(currentConfirmation && !message?.restricted_at ? confirmationDetails(confirmationPayload) ?? [] : []),
          ...(selected ? [{ label: "Выбранный отчёт:", children: selected.label }] : []),
        ],
      });
    }
    if (state && state !== log.from_state) events.push({
      key: `${key}-state`, at: log.at, status: requestStateText(state, "ru"),
    });
  }

  if (confirmation && !shownConfirmation) {
    const summary = text(confirmationPayload?.summary);
    const matches = messages.filter(message => message.channel === "resident" && summary && message.text === summary);
    const message = matches.find(entry => confirmationAt !== Infinity && timestamp(entry.created_at) === confirmationAt)
      ?? matches.at(-1);
    if (message) consumed.add(message.id);
    const visible = !message?.restricted_at && (manage || !!message);
    const selected = visible ? chosenReport(confirmationPayload?.selected_task_report_id) : undefined;
    if (summary || confirmationPayload?.task_results) events.push({
      key: "confirmation", kind: "report", title: "Итоговый ответ", at: confirmation.sent_at ?? message?.created_at,
      actor: text(message?.author_name),
      version: text(String(confirmation.version ?? request.confirmation_version ?? "")),
      detail: message?.restricted_at ? "Сообщение скрыто" : visible ? summary : undefined,
      files: [...(files(message) ?? []), ...(selected?.photos ?? [])],
      extraFields: [
        ...(visible ? confirmationDetails(confirmationPayload) ?? [] : []),
        ...(selected ? [{ label: "Выбранный отчёт:", children: selected.label }] : []),
      ],
    });
  }

  for (const message of messages) {
    if (consumed.has(message.id)) continue;
    const received = message.author_kind === "author" || (request.author_person_id && message.author_person_id === request.author_person_id);
    events.push({
      key: `message-${message.id}`, kind: "request", at: message.created_at, actor: text(message.author_name),
      title: message.channel === "internal" ? "Внутреннее сообщение" : received ? "Сообщение жителя" : "Сообщение в переписке",
      detail: message.restricted_at ? "Сообщение скрыто" : text(message.text),
      files: files(message),
    });
  }

  return events;
}

function relatedTaskEntries(task: TimelineTask, requestId: string): Entry[] {
  const { description } = taskInstruction({ ...task, request_id: requestId });
  const activity = taskTimeline({ task, description: description || task.title || undefined, log: task.log ?? [], reports: task.reports ?? [] });
  return activity.flatMap<Entry>(item => {
    const key = `task-${task.id}-${item.key}`;
    if ("status" in item) return [{ ...item, key, status: `${task.number} · ${item.status}` }];
    if (item.kind === "accepted" && !item.detail && !item.documents?.length) return [];
    const creation = item.kind === "task";
    return [{
      ...item, key, taskReference: task,
      taskAssignee: creation ? item.taskAssignee ?? text(task.assignee_name) : undefined,
      extraFields: creation ? [{ label: "Статус задания:", children: taskStateText(task.state, "ru") }] : undefined,
    }];
  });
}

export function RequestMilestones({ request, tasks, manage, onReviewSaved }: {
  request: Row; tasks: TimelineTask[]; manage: boolean; onReviewSaved: () => Promise<void>;
}) {
  const creation = requestCreation(request);
  // Дата создания черновика предшествует регистрации и первому статусу.
  creation.at = request.created_at ?? creation.at;
  const created = (request.log as Row[] | undefined)?.find(entry => entry.from_state === null);
  creation.actor = text(created?.actor_name) ?? creation.actor;
  const entries = [
    ...requestEvents(request, manage, tasks),
    ...tasks.flatMap(task => relatedTaskEntries(task, String(request.id))),
  ].sort((a, b) => timestamp(a.at) - timestamp(b.at));
  const ordered = [creation, ...entries].reverse();
  const firstTask = ordered.find(item => !("status" in item) && !!item.taskReference);
  return <section aria-label="Хронология обращения" className="task-milestones">
    <h4 className="mb-3 text-sm font-semibold">Хронология обращения</h4>
    <ol className="m-0 grid list-none gap-3 p-0">
      {ordered.map(item => {
        if ("status" in item) return <TimelineStatus key={item.key} item={item} />;
        const task = item.kind === "report" && item.taskReference
          ? tasks.find(task => task.id === item.taskReference?.id) : undefined;
        const version = task?.reports?.at(-1)?.version;
        const canReview = manage && task?.state === "on_review" && version != null && String(version) === item.version;
        return <MilestoneCard key={item.key} item={item} anchor={item === firstTask ? "request-tasks" : undefined}
          actions={canReview && <RequestTaskReview taskId={task.id} reportVersion={version} onSaved={onReviewSaved} />} />;
      })}
    </ol>
  </section>;
}
