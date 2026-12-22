import { Alert, AlertDescription, Button, Input, Label, Textarea } from "@munar/ui";
import { AlertCircle, ArrowLeft, Camera, Paperclip, Send } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { demoDay, localStamp, newReport, taskNumber, type Event, type Report, type Task } from "./model";
import { Panel } from "./task-detail";
import { attachmentKind, ReportAttachments } from "./media-gallery";

export const actions = {
  decline: ["Отказ от назначения", "Передать отказ"],
  visit: ["Предложить время визита", "Предложить время"],
  "no-access": ["Нет доступа на объект", "Сообщить об отсутствии доступа"],
  pause: ["Запросить приостановку", "Отправить запрос"],
  problem: ["Сообщить о проблеме", "Отправить сообщение"],
  question: ["Уточнить задание", "Отправить вопрос"],
} as const;
export type Action = keyof typeof actions;

export function canOpen(task: Task, action: string) {
  if (task.canExecute === false) return false;
  const accepted = task.status === "accepted" || task.status === "rework";
  const started = task.status === "working";
  switch (action) {
    case "decline": return task.status === "awaiting";
    case "visit": return task.visitRequired && (accepted || started);
    case "no-access": return task.visit?.state === "confirmed" && (accepted || started);
    case "problem":
    case "report": return started;
    case "pause": return (task.status === "accepted" || started) && !task.pauseRequested;
    case "question": return task.canAsk !== false && (accepted || started || task.status === "suspended");
    default: return false;
  }
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return <div className="field"><Label htmlFor={id}>{label}</Label>{children}</div>;
}

function FormFrame({ task, title, children }: { task: Task; title: string; children: ReactNode }) {
  return <div className="form-page">
    <Button asChild variant="ghost" className="back-link"><a href={`#/task/${task.id}`}><ArrowLeft /> К заданию</a></Button>
    <header className="form-title"><p className="detail-meta">{taskNumber(task)} · {task.title}</p><h1 tabIndex={-1}>{title}</h1></header>
    {children}
  </div>;
}

function FormError({ error }: { error: string }) {
  return error && <Alert className="notice-alert" role="alert"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>;
}

export function ReportForm({ task, save, send, busy = false }: { task: Task; save: (report: Report) => void; send: (report: Report) => void; busy?: boolean }) {
  const [draft, setDraft] = useState(() => newReport(task.draft));
  const [error, setError] = useState("");
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  function change(patch: Partial<Report>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    save(next);
  }
  function attach(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    const documentType = /^application\/(pdf|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/;
    if (selected.some(file => attachmentKind(file) === "document" && !documentType.test(file.type) && !/\.(pdf|docx?)$/i.test(file.name))) {
      setError("Выберите фото, видео, PDF или документ Word.");
      return;
    }
    if (draft.files.length + selected.length > 6 || selected.some(file => file.size > 10 * 1024 * 1024)) {
      setError("Можно добавить до 6 файлов. Размер каждого — до 10 МБ.");
      return;
    }
    setError("");
    change({ files: [...draft.files, ...selected.map(file => ({ id: crypto.getRandomValues(new Uint32Array(4)).join("-"), file }))] });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!draft.result.trim()) {
      setError("Укажите результат работы.");
      return;
    }
    if (!task.requiredEvidence && task.photoRequired && !draft.files.some(item => attachmentKind(item.file) === "photo")) {
      setError("Приложите фото результата.");
      return;
    }
    send({ ...draft, result: draft.result.trim() });
  }
  return <FormFrame task={task} title="Отчёт о выполнении">
    <form onSubmit={submit} className="work-form">
      <fieldset disabled={busy} className="work-fields" aria-label="Данные отчёта">
      <Panel title="Выполненная работа">
        <Field label="Дата и время выполнения" id="finished"><Input id="finished" required type="datetime-local" value={draft.finished} onChange={e => change({ finished: e.target.value })} /></Field>
        <Field label="Результат" id="result"><Textarea id="result" required maxLength={3000} placeholder="Что сделано, результат проверки и оставшиеся ограничения" value={draft.result} onChange={e => change({ result: e.target.value })} /></Field>
      </Panel>
      <Panel title="Фото, видео и документы">
        <p className="subtle">{task.photoRequired ? "Требуется фото результата. " : ""}До 6 файлов по 10 МБ.</p>
        <div className="actions-inline">
          <Button type="button" variant="outline" onClick={() => camera.current?.click()}><Camera />Снять фото</Button>
          <Button type="button" variant="outline" onClick={() => files.current?.click()}><Paperclip />Добавить файлы</Button>
        </div>
        <input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={attach} />
        <input ref={files} hidden type="file" accept="image/*,video/*,.pdf,.doc,.docx" multiple onChange={attach} />
        {!!draft.files.length && <ReportAttachments files={draft.files}
          remove={id => change({ files: draft.files.filter(item => item.id !== id) })} />}
      </Panel>
      </fieldset>
      <div className="work-actions"><FormError error={error} /><Button type="submit" disabled={busy}><Send />Отправить на проверку</Button></div>
    </form>
  </FormFrame>;
}

export function ActionForm({ task, action, save, busy = false, connected = false }: {
  task: Task; action: Action; busy?: boolean; connected?: boolean;
  save: (event: Event, patch: Partial<Task> | undefined, fields: Record<string, string>, files?: File[]) => void;
}) {
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? "").trim();
    const fields = Object.fromEntries(Array.from(values, ([name, value]) => [name, String(value).trim()]));
    const files = values.getAll("problem-photos").filter((value): value is File => value instanceof File && value.size > 0);
    const at = localStamp();
    const note = get("note");
    if (action === "visit") {
      const day = get("day"), start = get("start"), end = get("end");
      if (start >= end || day + "T" + start <= at) {
        setError("Выберите будущий интервал. Время окончания должно быть позже начала.");
        return;
      }
      save({ title: "Предложено время визита", at, text: [day, start + "–" + end, note].filter(Boolean).join(" · ") },
        { visit: { day, start, end, state: "proposed", note } }, fields);
      return;
    }
    if (!note || (action === "no-access" && !get("contact")) || (action === "pause" && !get("next"))) {
      setError("Заполните обязательные поля.");
      return;
    }
    if (action === "no-access" && get("occurred") > at) {
      setError("Укажите фактическое время без доступа, которое уже наступило.");
      return;
    }
    const updates: Partial<Record<Action, Partial<Task>>> = {
      decline: { status: "declined" },
      pause: { pauseRequested: true, returnState: task.status as Task["returnState"] },
      "no-access": { visit: { ...task.visit!, state: "no-access" } },
    };
    const title = {
      decline: "Назначение отклонено исполнителем", pause: "Запрошена приостановка",
      problem: "Сообщение о проблеме передано", question: "Вопрос передан администратору",
      "no-access": "Зафиксировано отсутствие доступа",
    }[action];
    const text = action === "no-access" ? `${get("occurred").replace("T", " ")} · ${note}\nПопытки связи: ${get("contact")}`
      : action === "pause" ? `${note}\nСледующий шаг: ${get("next")}\nДата проверки: ${get("day")}` : note;
    save({ title, at, text }, updates[action], fields, files);
  }
  return <FormFrame task={task} title={actions[action][0]}>
    <form onSubmit={submit} className="work-form"><Panel title={action === "visit" ? "Предлагаемый интервал" : "Подробности"}>
      {action === "visit" && <>
        <Field label="Дата визита" id="day"><Input id="day" name="day" type="date" min={demoDay()} defaultValue={task.visit?.day ?? demoDay(1)} required /></Field>
        <div className="time-grid">
          <Field label="С" id="start"><Input id="start" name="start" type="time" defaultValue={task.visit?.start ?? "10:00"} required /></Field>
          <Field label="До" id="end"><Input id="end" name="end" type="time" defaultValue={task.visit?.end ?? "11:00"} required /></Field>
        </div>
      </>}
      {action === "no-access" && <Field label="Фактическое время" id="occurred"><Input id="occurred" name="occurred" type="datetime-local" defaultValue={localStamp()} max={localStamp()} required /></Field>}
      <Field label={action === "visit" ? "Комментарий к визиту" : action === "question" ? "Ваш вопрос" : action === "problem" ? "Что обнаружили" : "Причина"} id="note">
        <Textarea id="note" name="note" required={action !== "visit"} maxLength={2000} />
      </Field>
      {connected && action === "problem" && <>
        <Field label="Место проблемы" id="problem-place"><Input id="problem-place" name="problem-place" defaultValue={task.address} required /></Field>
        <Field label="Фотографии проблемы" id="problem-photos"><Input id="problem-photos" name="problem-photos" type="file" accept="image/*" multiple required /></Field>
      </>}
      {action === "no-access" && <Field label="Как пытались связаться" id="contact"><Textarea id="contact" name="contact" required maxLength={1200} /></Field>}
      {action === "pause" && <>
        <Field label="Что нужно сделать дальше" id="next"><Textarea id="next" name="next" required maxLength={1200} /></Field>
        <Field label="Дата следующей проверки" id="day"><Input id="day" name="day" type="date" min={demoDay()} defaultValue={demoDay(1)} required /></Field>
      </>}
    </Panel><div className="work-actions"><FormError error={error} /><Button type="submit" disabled={busy}><Send />{actions[action][1]}</Button></div></form>
  </FormFrame>;
}
