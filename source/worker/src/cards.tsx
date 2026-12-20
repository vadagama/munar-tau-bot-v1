import { taskInstruction } from "../../core/src/domains/tasks/instruction";
import { useRef, useState } from "react";
import { DetailHeading, ProcessSection, WorkHeading } from "./detail-layout";
import { Badge, Button, Card, CardContent, LocalMediaGallery, MediaPicker, SavedMediaGallery, requestKindIcons } from "@munar/ui";
import { ChevronRight, ClipboardList, Clock, Flag, UserRound, CircleCheck, PlayCircle, Send, Undo2, MessageSquare, CircleHelp, CircleX } from "lucide-react";
import "../../ui/src/components/ui/media-attachments.css";
import { api } from "./api";
import {
  dateText,
  stateText,
  type FileRef,
  type Lang,
  langText,
  type RecordItem,
} from "./model";

import { RequestProcess, type ProcessCard } from "./request-process";

export type Perform = (action: () => Promise<unknown>) => void;
const post = (path: string, body: object) =>
  api(path, { method: "POST", body });
type Application = RecordItem & {
  version: number;
  can_accept: boolean;
  actions: string[];
  plate_number?: string;
  barrier_name?: string;
  applicant_comment?: string;
  entrance?: string;
  files?: FileRef[];
  messages?: Message[];
};
type Message = {
  id: string;
  text: string;
  author_name?: string;
  created_at?: string;
  gate_opened_at?: string | null;
  channel?: string;
  restricted_at?: string;
};
type Evidence = { id: string; kind: string; required: boolean };
type Report = {
  id: string;
  version: number;
  result: string;
  performed_at: string;
  attachments?: FileRef[];
  missing_evidence?: string[];
};
type Task = RecordItem & {
  version: number;
  instruction: string;
  request_id?: string | null;
  template_id?: string | null;
  can_execute: boolean;
  can_manage: boolean;
  can_approve: boolean;
  linked_request?: { id: string; number: string };
  required_evidence?: Evidence[];
  reports?: Report[];
  log?: {
    id: string;
    reason?: string;
    meta?: { action?: string; expected_result?: string };
  }[];
};
type RequestCard = ProcessCard & {
  version: number;
  can_manage: boolean;
  attachments?: FileRef[];
  messages?: Message[];
  author_name?: string;
  created_at?: string;
  urgency?: string;
  place_label?: string;
};
type Props = { run: Perform; lang: Lang; busy: boolean };

async function resolveAttachmentUrl(id: string) {
  const result = await api<{ url: string }>(`/v1/files/${encodeURIComponent(id)}/url`);
  return result.url;
}

export function Attachments(
  { files, lang }: { files?: FileRef[]; lang: Lang },
) {
  return <SavedMediaGallery fullscreen files={(files ?? []).filter(file => !file.status || file.status === "complete")}
    kk={lang === "kk"} resolveUrl={resolveAttachmentUrl} />;
}
function Messages({ items, lang }: { items?: Message[]; lang: Lang }) {
  const visible = items?.filter((message) =>
    !message.restricted_at &&
    (!message.channel || message.channel === "resident")
  );
  if (!visible?.length) return null;
  return (
    <section>
      <h2>{langText(lang, "Переписка", "Хат алмасу")}</h2>
      {visible.map((message) => (
        <div className="resident-message" key={message.id}>
          {message.author_name && <strong>{message.author_name}</strong>}
          {message.gate_opened_at && <p>{langText(lang, "Шлагбаум открыт", "Шлагбаум ашылды")} · {dateText(message.gate_opened_at, lang)}</p>}
          {message.text && <p className="resident-pre-wrap">{message.text}</p>}
          {!message.gate_opened_at && message.created_at && (
            <time>{dateText(message.created_at, lang)}</time>
          )}
        </div>
      ))}
    </section>
  );
}

const applicationActions: Record<string, [string, string]> = {
  message: ["Написать", "Хабарлама жазу"],
  clarify: ["Запросить уточнение", "Нақтылау сұрау"],
  answer: ["Ответить на уточнение", "Нақтылауға жауап беру"],
  result: ["Передать результат", "Нәтижені жіберу"],
  confirm: ["Подтвердить выполнение", "Орындалуын растау"],
  return: ["Вернуть на доработку", "Түзетуге қайтару"],
  reject: ["Отказать", "Бас тарту"],
  admin_close: ["Закрыть после проверки", "Тексеріп жабу"],
  decline_cancel: ["Отклонить отмену", "Күшін жоюдан бас тарту"],
};
export function ApplicationDetails(
  { card, run, busy, lang }: Props & { card: Application },
) {
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const [action, setAction] = useState("");
  const [note, setNote] = useState("");
  const base = "/v1/access-applications/" + card.id;
  const status = stateText(card, "applications", lang);
  const description = [card.barrier_name, card.entrance, card.plate_number, card.applicant_comment || card.description].filter(Boolean);
  const needsText = action !== "confirm";
  return (
    <>
      <WorkHeading card={card} lang={lang} status={status} />
      <ProcessSection lang={lang} status={status}>
      {card.reaction_due_at && <p>{t("Срок реакции", "Жауап беру мерзімі")} · {dateText(card.reaction_due_at, lang)}</p>}
      {card.can_accept && (
        <Button
          disabled={busy}
          onClick={() =>
            run(() =>
              post(base + "/accept", { expected_version: card.version })
            )}
        >
          <CircleCheck size={16} aria-hidden />{t("Принять в работу", "Жұмысқа қабылдау")}
        </Button>
      )}
      <div className="actions">
        {card.actions.filter((key) => applicationActions[key]).map((key) => {
          if (key === "result" && card.kind === "gate_opening") {
            return <Button key={key} disabled={busy} onClick={() => run(() => post(base + "/actions", {
              action: "result", text: "", gate_outcome: "opened", expected_version: card.version,
            }))}>
              <CircleCheck size={16} aria-hidden />{t("Открыть шлагбаум", "Шлагбаумды ашу")}
            </Button>;
          }
          const Icon = ({message: MessageSquare, clarify: CircleHelp, reject: CircleX, return: Undo2, confirm: CircleCheck} as Record<string, typeof Send>)[key] ?? Send;
          return <Button
            key={key}
            disabled={busy}
            variant={key === "result" ? "default" : "outline"}
            onClick={() => setAction(key)}
          >
            <Icon size={16} aria-hidden />{applicationActions[key]?.[lang === "kk" ? 1 : 0]}
          </Button>;
        })}
      </div>
      {action && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              post(base + "/actions", {
                action,
                text: note,
                expected_version: card.version,
              })
            );
          }}
        >
          <label>
            {t("Комментарий", "Пікір")}
            <textarea
              required={needsText}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <Button disabled={busy}>{t("Сохранить", "Сақтау")}</Button>
        </form>
      )}
      </ProcessSection>
      <section className="resident-detail-content">
        <h2>{t("Описание", "Сипаттама")}</h2>
        {!description.length && !card.files?.length && <p>{t("Описание не добавлено.", "Сипаттама қосылмаған.")}</p>}
        {description.map((line, i) => <p className="resident-pre-wrap" key={i}>{line}</p>)}
        <Attachments files={card.files} lang={lang} />
      </section>
      <Messages items={card.messages} lang={lang} />
    </>
  );
}

async function saveReport(
  card: Task,
  result: string,
  performedAt: string,
  files: File[],
  uploaded: Map<File, string>,
  lang: Lang,
) {
  if (files.length > 10) {
    throw new Error(
      langText(
        lang,
        "В отчёте можно приложить до 10 файлов",
        "Есепке 10 файлға дейін тіркеуге болады",
      ),
    );
  }
  const remaining = [...files];
  const assigned = [...card.required_evidence ?? []].sort((a, b) =>
    Number(b.required) - Number(a.required) ||
    Number(b.kind === "photo") - Number(a.kind === "photo")
  )
    .map((rule) => {
      const index = remaining.findIndex((file) =>
        rule.kind !== "photo" || file.type.startsWith("image/")
      );
      const file = index < 0 ? undefined : remaining.splice(index, 1)[0];
      if (rule.required && !file) {
        throw new Error(
          langText(
            lang,
            "Приложите обязательные материалы",
            "Міндетті материалдарды тіркеңіз",
          ),
        );
      }
      return { rule, file };
    });
  for (const file of files) {
    let id = uploaded.get(file);
    if (!id) {
      const draft = await post("/v1/files/upload-url", {
        owner_type: "task",
        owner_id: card.id,
        filename: file.name,
        size: file.size,
        mime: file.type || "application/octet-stream",
      }) as { attachment_id: string };
      id = draft.attachment_id;
      uploaded.set(file, id);
    }
    try {
      await post(`/v1/files/${id}/complete`, {});
    } catch {
      await api(`/v1/files/${id}/upload`, { method: "POST", body: file });
      await post(`/v1/files/${id}/complete`, {});
    }
  }
  await post(`/v1/tasks/${card.id}/reports`, {
    version: card.version,
    performed_work: result,
    limitations: "",
    result,
    performed_at: performedAt + ":00+05:00",
    evidence: assigned.map(({ rule, file }) => ({
      requirement_id: rule.id,
      attachment_ids: file ? [uploaded.get(file)] : [],
    })),
    additional_attachment_ids: remaining.map((file) => uploaded.get(file)),
  });
}

export function TaskDetails({ card, run, busy, lang }: Props & { card: Task }) {
  const { object, description } = taskInstruction(card);
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const [result, setResult] = useState("");
  const [at, setAt] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [reportOpen, setReportOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const uploaded = useRef(new Map<File, string>());
  const status = stateText(card, "tasks", lang);
  const last = card.reports?.at(-1);
  const returned = card.log?.slice().reverse().find((log) =>
    log.meta?.action === "return"
  );
  const transition = (action: string, extra: object = {}) =>
    post(`/v1/tasks/${card.id}/transitions`, {
      action,
      version: card.version,
      ...extra,
    });
  return (
    <>
      <WorkHeading task card={card} lang={lang} status={status} />
      <ProcessSection lang={lang} status={status}>
        {card.due_at && (
          <p>{t("Срок", "Мерзімі")} · {dateText(card.due_at, lang)}</p>
        )}
      {card.can_execute && card.state === "awaiting_acceptance" && (
        <Button
          disabled={busy}
          onClick={() => run(() => transition("accept"))}
        >
          <CircleCheck size={16} aria-hidden />{t("Принять задание", "Тапсырманы қабылдау")}
        </Button>
      )}
      {card.can_execute && card.state === "accepted" && (
        <Button
          disabled={busy}
          onClick={() => run(() => transition("start"))}
        >
          <PlayCircle size={16} aria-hidden />{t("Начать работу", "Жұмысты бастау")}
        </Button>
      )}
      {card.can_execute && ["in_progress", "rework"].includes(card.state) && !reportOpen && (
        <Button onClick={() => setReportOpen(true)}><Send size={16} aria-hidden />{t("Отправить отчёт", "Есепті жіберу")}</Button>
      )}
      {card.can_execute && ["in_progress", "rework"].includes(card.state) && reportOpen && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              saveReport(card, result.trim(), at, files, uploaded.current, lang)
            );
          }}
        >
          <label>
            {t("Что сделано", "Атқарылған жұмыс")}
            <textarea
              required
              value={result}
              onChange={(e) => setResult(e.target.value)}
            />
          </label>
          <label>
            {t("Время выполнения (Алматы)", "Орындалған уақыт (Алматы)")}
            <input
              required
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
            />
          </label>
          <MediaPicker kk={lang === "kk"} busy={busy}
            onPick={selected => setFiles(previous => [...previous, ...selected])} />
          <LocalMediaGallery fullscreen kk={lang === "kk"} files={files} busy={busy}
            onRemove={index => setFiles(previous => previous.filter((_, i) => i !== index))} />
          <Button type="button" variant="outline" disabled={busy} onClick={() => setReportOpen(false)}>{t("Отмена", "Бас тарту")}</Button>
          <Button disabled={busy || !result.trim()}>
            <Send size={16} aria-hidden />{t("Отправить отчёт", "Есепті жіберу")}
          </Button>
        </form>
      )}
      {card.can_manage && last && card.state === "on_review" && (
        <section>
          {card.can_approve && !last.missing_evidence?.length && (
            <Button
              disabled={busy}
              onClick={() =>
                run(() =>
                  transition("approve", {
                    report_version: last.version,
                    result_checked: true,
                  })
                )}
            >
              <CircleCheck size={16} aria-hidden />{t("Принять отчёт", "Есепті қабылдау")}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              setReturning(true);
              setResult("");
              setAt("");
            }}
          >
            <Undo2 size={16} aria-hidden />{t("Вернуть на доработку", "Түзетуге қайтару")}
          </Button>
          {returning && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                run(() =>
                  transition("return", {
                    report_version: last.version,
                    expected_result: result.trim(),
                    rework_due_at: at + ":00+05:00",
                  })
                );
              }}
            >
              <label>
                {t("Что исправить", "Нені түзету керек")}
                <textarea
                  required
                  value={result}
                  onChange={(e) => setResult(e.target.value)}
                />
              </label>
              <label>
                {t("Срок исправления (Алматы)", "Түзету мерзімі (Алматы)")}
                <input
                  required
                  type="datetime-local"
                  value={at}
                  onChange={(e) => setAt(e.target.value)}
                />
              </label>
              <Button disabled={busy || !result.trim()}>
                {t("Отправить замечание", "Ескертуді жіберу")}
              </Button>
            </form>
          )}
        </section>
      )}
      </ProcessSection>
      <section className="resident-detail-content">
        <h2>{t("Описание", "Сипаттама")}</h2>
        <p className="resident-pre-wrap">{[object, description].filter(Boolean).join("\n\n")}</p>
        {card.state === "rework" && returned && (
          <p>{returned.meta?.expected_result ?? returned.reason}</p>
        )}
      </section>
      {card.linked_request && <section className="resident-detail-content"><h2>{t("Связанное обращение", "Байланысты өтініш")}</h2>
        <a className="resident-record" href={"#requests/" + card.linked_request.id}>{card.linked_request.number}<ChevronRight className="resident-record-arrow" size={18} aria-hidden /></a>
      </section>}
      {card.reports?.map((report) => (
        <section key={report.id}>
          <h2>{t("Отчёт", "Есеп")} {report.version}</h2>
          <p className="resident-pre-wrap">{report.result}</p>
          <time>{dateText(report.performed_at, lang)}</time>
          <Attachments files={report.attachments} lang={lang} />
        </section>
      ))}
    </>
  );
}

export function RequestDetails(
  { card, run, busy, lang }: Props & { card: RequestCard },
) {
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState("");
  const [people, setPeople] = useState<{ id: string; full_name: string }[]>();
  const [peopleError, setPeopleError] = useState(false);
  const kindLabels: Record<string, string> = {
    request: t("Заявка на работу", "Жұмысқа өтінім"), question: t("Вопрос", "Сұрақ"),
    complaint: t("Жалоба", "Шағым"), emergency: t("Экстренная ситуация", "Төтенше жағдай"),
  };
  const urgencyLabels: Record<string, string> = {
    low: t("Низкая", "Төмен"), normal: t("Обычная", "Қалыпты"),
    high: t("Высокая", "Жоғары"), critical: t("Критичная", "Аса шұғыл"),
  };
  const KindIcon = requestKindIcons.get(card.kind ?? "") ?? ClipboardList;
  const base = "/v1/requests/" + card.id;
  const transition = (action: string, payload: object = {}) =>
    post(base + "/transitions", {
      action,
      expected_version: card.version,
      payload,
    });
  return (
    <>
      <DetailHeading number={card.number} status={stateText(card, "requests", lang)}>
        <p className="resident-record-time"><KindIcon size={14} aria-hidden />
          {[kindLabels[card.kind ?? ""] ?? card.kind, card.place_label || card.location_text || t("Общая территория", "Ортақ аумақ")].filter(Boolean).join(" · ")}
        </p>
        {card.created_at && <time className="resident-record-time" dateTime={card.created_at}><Clock size={14} aria-hidden />{dateText(card.created_at, lang)}</time>}
        <p className="resident-record-time">
          <UserRound size={14} aria-hidden="true" />
          <span>{t("Инициатор", "Бастамашы")}: {card.author_name || "—"}</span>
        </p>
        <p className="resident-record-time">
          <Flag size={14} aria-hidden="true" />
          <span>{t("Срочность", "Шұғылдығы")}: {urgencyLabels[card.urgency ?? "normal"] ?? card.urgency}</span>
        </p>
      </DetailHeading>
      {card.can_manage && <RequestProcess card={card} lang={lang} busy={busy} run={run} />}
      <section className="resident-detail-content">
        <h2>{t("Описание", "Сипаттама")}</h2>
        <p className="resident-pre-wrap">{card.description || card.title || t("Описание не добавлено.", "Сипаттама қосылмаған.")}</p>
        <SavedMediaGallery fullscreen files={(card.attachments ?? []).filter(file => !file.status || file.status === "complete")}
          kk={lang === "kk"} resolveUrl={resolveAttachmentUrl} />
      </section>
      {!!card.tasks?.length && <Card className="worker-linked-tasks">
        <CardContent className="resident-detail-content">
          <h2>{t("Связанные задания", "Байланысты тапсырмалар")}</h2>
          <ul>{card.tasks.map(task => <li key={task.id}>
            <a className="resident-record" href={"#tasks/" + task.id}>
              <strong>{task.number} {task.title}</strong>
              <p className="resident-record-time">
                <UserRound size={16} role="img" aria-label={t("Исполнитель", "Орындаушы")} />
                {task.assignee_name || t("Не назначен", "Тағайындалмаған")}
              </p>
              <Badge variant="secondary">{stateText(task, "tasks", lang)}</Badge>
              <ChevronRight size={18} className="resident-record-arrow" aria-hidden="true" />
            </a>
          </li>)}</ul>
        </CardContent>
      </Card>}
      <Messages items={card.messages} lang={lang} />
      {card.can_manage && (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              run(() =>
                post(base + "/messages", {
                  text: message.trim(),
                  channel: "resident",
                  attachments: [],
                })
              );
            }}
          >
            <label>
              {t("Ответ жителю", "Тұрғынға жауап")}
              <textarea
                required
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>
            <Button disabled={busy || !message.trim()}>
              {t("Отправить ответ", "Жауап жіберу")}
            </Button>
          </form>
          {card.state === "new" && (
            <Button
              disabled={busy}
              onClick={() => run(() => transition("start_review"))}
            >
              {t("Взять на рассмотрение", "Қарауға алу")}
            </Button>
          )}
          {card.state === "reviewing" && (
            <section>
              {!people && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    setPeopleError(false);
                    void api<{ items: { id: string; full_name: string }[] }>(
                      base + "/task-assignees",
                    ).then((data) => setPeople(data.items)).catch(() =>
                      setPeopleError(true)
                    );
                  }}
                >
                  {t("Назначить задание", "Тапсырма беру")}
                </Button>
              )}
              {peopleError && (
                <p role="alert">
                  {t(
                    "Не удалось загрузить исполнителей",
                    "Орындаушылар жүктелмеді",
                  )}
                </p>
              )}
              {people && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    run(() =>
                      post(base + "/start-work", {
                        expected_version: card.version,
                        plan,
                        assignee_person_id: assignee,
                        due_at: due + ":00+05:00",
                      })
                    );
                  }}
                >
                  <label>
                    {t("Исполнитель", "Орындаушы")}
                    <select
                      required
                      value={assignee}
                      onChange={(e) => setAssignee(e.target.value)}
                    >
                      <option value="">
                        {t("Выберите сотрудника", "Қызметкерді таңдаңыз")}
                      </option>
                      {people.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.full_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Что сделать", "Не істеу керек")}
                    <textarea
                      required
                      value={plan}
                      onChange={(e) => setPlan(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("Срок (Алматы)", "Мерзімі (Алматы)")}
                    <input
                      required
                      type="datetime-local"
                      value={due}
                      onChange={(e) => setDue(e.target.value)}
                    />
                  </label>
                  <Button disabled={busy || !plan.trim()}>
                    {t("Создать задание", "Тапсырма жасау")}
                  </Button>
                </form>
              )}
            </section>
          )}

        </>
      )}
    </>
  );
}
