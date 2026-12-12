import { residentDate } from "./record-date";
import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, Clock } from "lucide-react";
import { apiFetch } from "./api";
import { Alert, AlertDescription, LoadingPlaceholder } from "@munar/ui";
import { Badge, Button, Card, CardContent, Input, Label, Textarea } from "@munar/ui";
import { RequestAccess, RequestVisits } from "./request-access";
import { requestStateText } from "../../core/src/locales/requests";

export interface ResidentRequest {
  id: string;
  number: string | null;
  state: string;
  description: string;
  created_at: string;
  kind?: string;
  location_text?: string | null;
}

const statusVariants = new Map<string, NonNullable<ComponentProps<typeof Badge>["variant"]>>([
  ["reviewing", "info-light"], ["in_work", "info-light"],
  ["need_clarification", "warning-light"], ["awaiting_confirmation", "warning-light"], ["rework", "warning-light"],
  ["closed", "success-light"], ["rejected", "destructive-light"],
]);

export const requestKinds: Record<string, [string, string]> = {
  request: ["Заявка на работу", "Жұмысқа өтініш"], question: ["Вопрос", "Сұрақ"],
  complaint: ["Жалоба", "Шағым"], emergency: ["Экстренная ситуация", "Шұғыл жағдай"],
};

export function residentRequestKind(kind: string | undefined, kk: boolean) {
  return (requestKinds[kind ?? ""] ?? ["Обращение", "Өтініш"])[kk ? 1 : 0];
}

export function ResidentRequestCard({ item, kk }: { item: ResidentRequest; kk: boolean }) {
  return <a className="resident-record" href={`#requests/${item.id}`}>
    <p>{item.number ?? (kk ? "Жоба" : "Черновик")} · {residentRequestKind(item.kind, kk)}</p>
    <h2>{item.description}</h2>
    <p className="resident-record-time"><Clock size={16} aria-hidden="true" /><time dateTime={item.created_at}>{residentDate(item.created_at, kk)}</time></p>
    <Badge variant={statusVariants.get(item.state) ?? "secondary"}>{requestStateText(item.state, kk ? "kk" : "ru")}</Badge>
    <ChevronRight className="resident-record-arrow" size={19} aria-hidden="true" />
  </a>;
}

interface Attachment { id: string; owner_id: string; owner_type: string; filename: string; status: string }
interface RequestDetail extends ResidentRequest {
  place_label: string;
  version: number;
  can_act_as_author: boolean;
  can_share: boolean;
  participants: { person_id: string; role: string; revoked_at: string | null }[];
  premises_id: string | null;
  building_id: string | null;
  reopen_until?: string;
  appeal_pending?: boolean;
  cancel_request?: { pending: boolean } | null;
  confirmation: { version: number; payload: { summary?: string } } | null;
  rating: { value: number; withdrawn_at?: string } | null;
  can_comment: boolean;
  messages: { id: string; text: string; channel: string; author_name?: string; created_at: string }[];
  attachments: Attachment[];
}
interface PendingFile { file: File; id?: string; uploaded?: boolean; completed?: boolean }

export function ResidentRequestDetail({ id, lang }: { id: string; lang: "ru" | "kk" }) {
  const kk = lang === "kk";
  const [detail, setDetail] = useState<RequestDetail>();
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const [loadingError, setLoadingError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  const pending = useRef(false);
  const messageKey = useRef(crypto.randomUUID());
  const root = `/v1/requests/${id}`;
  const [reason, setReason] = useState("");
  const [score, setScore] = useState("");
  const [decision, setDecision] = useState("");
  const [decisionReason, setDecisionReason] = useState("");
  const [editing, setEditing] = useState(false);
  const [draftLocation, setDraftLocation] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftKind, setDraftKind] = useState("request");
  const actionKey = useRef({ operation: "", key: "" });

  async function perform(operation: string) {
    if (pending.current || !detail) return;
    pending.current = true; setBusy(true); setError("");
    const rationale = decision === operation ? decisionReason : reason;
    const fingerprint = JSON.stringify([operation, detail.version, rationale, score]);
    if (actionKey.current.operation !== fingerprint) actionKey.current = { operation: fingerprint, key: crypto.randomUUID() };
    try {
      if (operation === "delete_draft") {
        await apiFetch(`${root}/draft`, { method: "DELETE" });
        window.location.hash = "#requests";
        return;
      }
      if (operation === "rate") {
        await apiFetch(`${root}/rating`, { method: "POST", body: { value: Number(score), comment: reason.trim() } });
        setScore("");
      } else {
        await apiFetch(`${root}/transitions`, { method: "POST", idempotencyKey: actionKey.current.key,
          body: { action: operation, expected_version: detail.version, reason: rationale.trim(),
            payload: { confirmation_version: detail.confirmation?.version } } });
      }
      setReason(""); setDecision(""); setDecisionReason(""); refresh(value => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }

  async function updateDraft(event: FormEvent) {
    event.preventDefault();
    if (!detail || pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try {
      await apiFetch(root, { method: "PATCH", body: { expected_version: detail.version, kind: draftKind,
        text: draftDescription.trim(), location_text: draftLocation.trim(),
        premises_id: detail.premises_id, building_id: detail.building_id } });
      setEditing(false); refresh(value => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }
  useEffect(() => {
    let active = true;
    void apiFetch<RequestDetail>(`/v1/resident/requests/${id}`).then(value => {
      if (active) { setDetail(value); setLoadingError(false); }
    }).catch((reason: Error) => {
      if (active) { setDetail(undefined); setLoadingError(true); setError(reason.message); }
    });
    return () => { active = false; };
  }, [id, revision]);

  function attach(selected: FileList | null) {
    if (!selected?.length) return;
    messageKey.current = crypto.randomUUID();
    setFiles(previous => [...previous, ...Array.from(selected, file => ({ file }))]);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (pending.current || (!text.trim() && !files.length)) return;
    pending.current = true; setBusy(true); setError("");
    const ids: string[] = [];
    try {
      for (const [index, item] of files.entries()) {
        const prepared = item.id ?? (await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", {
          method: "POST", body: { owner_type: "request", owner_id: id, channel: "resident", filename: item.file.name, size: item.file.size, mime: item.file.type },
        })).attachment_id;
        setFiles(previous => previous.map((value, i) => i === index ? { ...value, id: prepared } : value));
        if (!item.uploaded) {
          if (item.id) await apiFetch(`/v1/files/${prepared}/retry`, { method: "POST" });
          await apiFetch(`/v1/files/${prepared}/upload`, { method: "POST", file: item.file });
          setFiles(previous => previous.map((value, i) => i === index ? { ...value, id: prepared, uploaded: true } : value));
        }
        if (!item.completed) {
          await apiFetch(`/v1/files/${prepared}/complete`, { method: "POST" });
          setFiles(previous => previous.map((value, i) => i === index ? { ...value, completed: true } : value));
        }
        ids.push(prepared);
      }
      if (detail?.state !== "draft") await apiFetch(`${root}/messages`, { method: "POST", idempotencyKey: messageKey.current,
        body: { text: text.trim(), channel: "resident", attachments: ids, source: "web" } });
      setText(""); setFiles([]); messageKey.current = crypto.randomUUID(); refresh(value => value + 1);
    } catch (reason) { setError((reason as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }

  async function download(attachment: Attachment) {
    setError("");
    try {
      const result = await apiFetch<{ url: string }>(`/v1/files/${attachment.id}/url`);
      if (!/^https?:\/\//i.test(result.url)) throw new Error(kk ? "Файл қолжетімсіз" : "Файл недоступен");
      const link = document.createElement("a");
      link.href = result.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.click();
    } catch (reason) { setError((reason as Error).message); }
  }

  function attachments(owner: string, type: string) {
    return detail?.attachments.filter(item => item.owner_id === owner && item.owner_type === type && item.status === "complete")
      .map(item => <Button key={item.id} variant="outline" onClick={() => void download(item)}>{item.filename}</Button>);
  }
  const operations: { id: string; label: string }[] = [];
  if (detail?.can_act_as_author) {
    if (!detail.cancel_request && ["new", "reviewing", "need_clarification", "in_work", "on_hold", "rework"].includes(detail.state)) {
      operations.push({ id: "cancel_request", label: kk ? "Өтініштен бас тарту" : "Отменить обращение" });
    }
    if (!detail.appeal_pending && detail.state === "rejected") operations.push({ id: "appeal_reject", label: kk ? "Шешімге шағымдану" : "Обжаловать отказ" });
    if (detail.state === "closed" && detail.reopen_until && Date.parse(detail.reopen_until) >= Date.now()) {
      operations.push({ id: "reopen", label: kk ? "Қайта ашу" : "Открыть повторно" });
    }
  }

  return <main className="resident-detail"><a className="resident-back" href="#requests"><ArrowLeft size={18} aria-hidden="true" />{kk ? "Артқа" : "Назад"}</a>
    <h1>{detail?.number ?? (kk ? "Өтініш" : "Обращение")}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error}
      {loadingError && <Button variant="outline" onClick={() => { setError(""); setLoadingError(false); refresh(value => value + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    </AlertDescription></Alert>}
    {!detail && !loadingError && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обращения"} />}
    {detail && <>
      <Card><CardContent className="resident-detail-content">
        <Badge variant={statusVariants.get(detail.state) ?? "secondary"}>{requestStateText(detail.state, lang)}</Badge>
        <p className="resident-pre-wrap">{detail.description}</p>
        <p>{detail.place_label}</p>
        <time dateTime={detail.created_at}>{residentDate(detail.created_at, kk)}</time>
        <div className="actions">{attachments(detail.id, "request")}</div>
      </CardContent></Card>
      {detail.can_act_as_author && detail.state === "draft" && (editing ?
        <ResidentRequestForm kk={kk} busy={busy} location={draftLocation} description={draftDescription} kind={draftKind}
          setLocation={setDraftLocation} setDescription={setDraftDescription} setKind={setDraftKind}
          onSubmit={updateDraft} onChange={() => undefined} onCancel={() => setEditing(false)} />
        : <div className="actions">
          <Button disabled={busy || files.length > 0} onClick={() => void perform("submit")}>{kk ? "Өтініш жіберу" : "Отправить обращение"}</Button>
          <Button variant="outline" disabled={busy} onClick={() => {
            setDraftLocation(detail.location_text ?? detail.place_label); setDraftDescription(detail.description);
            setDraftKind(detail.kind ?? "request"); setEditing(true);
          }}>{kk ? "Өзгерту" : "Изменить черновик"}</Button>
          <Button variant="outline" disabled={busy} onClick={() => {
            if (window.confirm(kk ? "Нобайды жою керек пе?" : "Удалить черновик?")) void perform("delete_draft");
          }}>{kk ? "Жою" : "Удалить черновик"}</Button>
        </div>)}
      {detail.confirmation && <Card><CardContent className="resident-detail-content">
        <h2>{kk ? "Жұмыс нәтижесі" : "Результат работ"}</h2>
        {detail.confirmation.payload.summary && <p className="resident-pre-wrap">{detail.confirmation.payload.summary}</p>}
        {detail.can_act_as_author && detail.state === "awaiting_confirmation" && <>
          <Label htmlFor="request-action-reason">{kk ? "Пысықтау себебі" : "Причина возврата на доработку"}</Label>
          <Textarea id="request-action-reason" disabled={busy} maxLength={3000} value={reason} onChange={e => setReason(e.target.value)} />
          <div className="actions">
            <Button disabled={busy} onClick={() => void perform("confirm_result")}>{kk ? "Нәтижені растау" : "Подтвердить результат"}</Button>
            <Button variant="outline" disabled={busy || !reason.trim()} onClick={() => void perform("return_result")}>{kk ? "Пысықтауға қайтару" : "Вернуть на доработку"}</Button>
          </div>
        </>}
      </CardContent></Card>}
      {detail.can_act_as_author && detail.state === "closed" && <Card><CardContent className="resident-detail-content">
        <h2>{kk ? "Бағалау" : "Оценка"}</h2>
        {detail.rating && !detail.rating.withdrawn_at ? <p>{detail.rating.value} / 5</p> : <form className="resident-detail-content"
          onSubmit={event => { event.preventDefault(); if (score) void perform("rate"); }}>
          <label className="grid gap-2">{kk ? "Жұмысты бағалаңыз" : "Оцените работу"}
            <select value={score} disabled={busy} required onChange={event => setScore(event.target.value)}>
              <option value="">{kk ? "Бағаны таңдаңыз" : "Выберите оценку"}</option>
              {[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <Label htmlFor="request-rating-comment">{kk ? "Пікір" : "Комментарий"}</Label>
          <Textarea id="request-rating-comment" disabled={busy} maxLength={3000} value={reason} onChange={event => setReason(event.target.value)} />
          <Button disabled={busy || !score}>{kk ? "Сақтау" : "Сохранить оценку"}</Button>
        </form>}
      </CardContent></Card>}
      {operations.length > 0 && <Card><CardContent className="resident-detail-content">
        <div className="actions">{operations.map(item => <Button key={item.id} variant="outline" disabled={busy} onClick={() => {
          setDecision(item.id); setDecisionReason("");
        }}>{item.label}</Button>)}</div>
        {decision && <form className="resident-detail-content" onSubmit={event => { event.preventDefault(); if (decisionReason.trim()) void perform(decision); }}>
          <label className="grid gap-2">{kk ? "Себеп" : "Причина"}<Textarea required maxLength={3000} disabled={busy}
            value={decisionReason} onChange={event => setDecisionReason(event.target.value)} /></label>
          <div className="actions">
            <Button disabled={busy || !decisionReason.trim()}>{kk ? "Растау" : "Подтвердить"}</Button>
            <Button variant="outline" type="button" disabled={busy} onClick={() => setDecision("")}>{kk ? "Артқа" : "Назад"}</Button>
          </div>
        </form>}
      </CardContent></Card>}
      {detail.state !== "draft" && <RequestVisits id={id} lang={lang}
        actionable={detail.can_comment && !["closed", "canceled", "rejected"].includes(detail.state)} />}
      {detail.can_share && <RequestAccess id={id} lang={lang} participants={detail.participants} onChanged={() => refresh(value => value + 1)} />}
      <Card><CardContent className="resident-detail-content">
        <h2>{detail.state === "draft" ? (kk ? "Тіркемелер" : "Вложения") : (kk ? "Хат алмасу" : "Переписка")}</h2>
        {detail.messages.filter(message => message.channel === "resident").map(message => <article key={message.id} className="resident-message">
          <strong>{message.author_name ?? (kk ? "Қатысушы" : "Участник")}</strong>
          <time dateTime={message.created_at}>{residentDate(message.created_at, kk)}</time>
          <p className="resident-pre-wrap">{message.text}</p><div className="actions">{attachments(message.id, "message")}</div>
        </article>)}
        {((detail.can_comment && !["closed", "canceled", "rejected"].includes(detail.state)) || (detail.state === "draft" && detail.can_act_as_author)) && <form className="resident-detail-content" onSubmit={send}>
          {detail.state !== "draft" && <><Label htmlFor="resident-message">{kk ? "Хабарлама" : "Сообщение"}</Label>
          <Textarea id="resident-message" value={text} disabled={busy} maxLength={3000} onChange={event => {
            messageKey.current = crypto.randomUUID(); setText(event.target.value);
          }} /></>}
          <div className="actions">
            {[
              { label: kk ? "Фото түсіру" : "Снять фото", accept: "image/*", capture: "environment" as const },
              { label: kk ? "Галереядан таңдау" : "Выбрать из галереи", accept: "image/*,video/*" },
              { label: kk ? "Файл тіркеу" : "Прикрепить файлы" },
            ].map(item => <label className="resident-attachment-picker" key={item.label}>{item.label}
              <input type="file" accept={item.accept} capture={item.capture} multiple={!item.capture} disabled={busy}
                onChange={event => { attach(event.currentTarget.files); event.currentTarget.value = ""; }} />
            </label>)}
          </div>
          {files.map((item, index) => <div key={index} className="actions">
            <span>{item.file.name}</span><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
              messageKey.current = crypto.randomUUID(); setFiles(previous => previous.filter((_, i) => i !== index));
            }}>{kk ? "Алып тастау" : "Убрать"}</Button>
          </div>)}
          <Button disabled={busy || (!text.trim() && !files.length)}>{detail.state === "draft" ? (kk ? "Файлдарды сақтау" : "Сохранить файлы") : (kk ? "Жіберу" : "Отправить")}</Button>
        </form>}
      </CardContent></Card>
    </>}
  </main>;
}

interface FormProps {
  kk: boolean;
  busy: boolean;
  location: string;
  description: string;
  kind: string;
  setKind: (value: string) => void;
  onDraft?: () => void;
  setLocation: (value: string) => void;
  setDescription: (value: string) => void;
  onChange: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}

export function ResidentRequestForm(props: FormProps) {
  const id = useId();
  const { kk, busy, location, description } = props;
  return <Card><CardContent>
    <form onSubmit={props.onSubmit} onChange={props.onChange} className="flex flex-col gap-5">
      <label className="grid gap-2">{kk ? "Өтініш түрі" : "Вид обращения"}
        <select value={props.kind} disabled={busy} onChange={event => props.setKind(event.target.value)}>
          {Object.keys(requestKinds).map(kind => <option value={kind} key={kind}>{residentRequestKind(kind, kk)}</option>)}
        </select>
      </label>
      {props.kind === "emergency" && <Alert><AlertDescription>{kk ? "Өмірге тікелей қауіп төнсе, қоңырау шалыңыз" : "При непосредственной угрозе жизни звоните"} <a href="tel:112">112</a>.</AlertDescription></Alert>}
      <div className="grid gap-2">
        <Label htmlFor={id + "-location"}>{kk ? "Мекенжай немесе орын" : "Адрес или место"}</Label>
        <Input id={id + "-location"} required disabled={busy} value={location} onChange={e => props.setLocation(e.target.value)} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={id + "-description"}>{kk ? "Не болды?" : "Что произошло?"}</Label>
        <Textarea id={id + "-description"} required disabled={busy} rows={5} value={description} onChange={e => props.setDescription(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !location.trim() || !description.trim()} aria-busy={busy}>{props.onDraft ? (kk ? "Жіберу" : "Отправить") : (kk ? "Сақтау" : "Сохранить")}</Button>
        {props.onDraft && <Button variant="outline" type="button" disabled={busy || !location.trim() || !description.trim()} onClick={props.onDraft}>{kk ? "Нобайды сақтау" : "Сохранить черновик"}</Button>}
        <Button variant="outline" type="button" disabled={busy} onClick={props.onCancel}>{kk ? "Артқа" : "Назад"}</Button>
      </div>
    </form>
  </CardContent></Card>;
}
