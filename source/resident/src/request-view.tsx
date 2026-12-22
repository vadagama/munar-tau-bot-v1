import { sortAddressRows } from "../../core/src/locales/registry";
import { FavoriteStar } from "./favorites";
import type { RequestTemplate } from "../../core/src/domains/resident-favorites/model";
import { ResidentBack, ResidentSelect } from "./presentation";
import { residentDate } from "./record-date";
import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent } from "react";
import { ChevronRight, ClipboardList, Clock, Star } from "lucide-react";
import { apiFetch } from "./api";
import { address, path as premisesPath, type Overview, type Premises } from "./premises-model";
import { Alert, AlertDescription, LoadingPlaceholder, LocalMediaGallery, MediaPicker, requestKindIcons, SavedMediaGallery } from "@munar/ui";
import { Badge, Button, Card, CardContent, Input, Label, Textarea } from "@munar/ui";
import { getResidentMediaUrl, submitResidentRequest, uploadResidentFile, type ResidentFileTransfer } from "./file-transfer";
import { RequestVisits } from "./request-access";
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
    <p>{item.number ?? (kk ? "Жіберілмеген" : "Не отправлено")} · {residentRequestKind(item.kind, kk)}</p>
    <h2>{item.description || (kk ? "Сипаттамасыз" : "Без описания")}</h2>
    <p className="resident-record-time"><Clock size={16} aria-hidden="true" /><time dateTime={item.created_at}>{residentDate(item.created_at, kk)}</time></p>
    {item.state !== "draft" && <Badge variant={statusVariants.get(item.state) ?? "secondary"}>{requestStateText(item.state, kk ? "kk" : "ru")}</Badge>}
    <ChevronRight className="resident-record-arrow" size={19} aria-hidden="true" />
  </a>;
}

interface Attachment { id: string; owner_id: string; owner_type: string; filename: string; status: string; mime?: string }
interface RequestDetail extends ResidentRequest {
  place_label: string;
  version: number;
  can_act_as_author: boolean;
  can_share: boolean;
  participants: { person_id: string; role: string; revoked_at: string | null }[];
  premises_id: string | null;
  building_id: string | null;
  appeal_pending?: boolean;
  cancel_request?: { pending: boolean } | null;
  confirmation: { version: number; payload: { summary?: string } } | null;
  rating: { value: number; withdrawn_at?: string } | null;
  can_comment: boolean;
  created_by: string;
  open_at?: string | null;
  messages: { id: string; author_person_id: string; text: string; channel: string; author_name?: string; created_at: string }[];
  attachments: Attachment[];
}
export function ResidentRequestDetail({ id, lang, recovery, onRecoveryClaimed }: {
  id: string;
  lang: "ru" | "kk";
  recovery?: { files: ResidentFileTransfer[]; error: string };
  onRecoveryClaimed?: () => void;
}) {
  const kk = lang === "kk";
  const [detail, setDetail] = useState<RequestDetail>();
  const [revision, refresh] = useState(0);
  const [error, setError] = useState(recovery?.error ?? "");
  const [loadingError, setLoadingError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ResidentFileTransfer[]>(() => recovery?.files ?? []);
  useEffect(() => { if (recovery) onRecoveryClaimed?.(); }, [recovery, onRecoveryClaimed]);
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
      if (operation === "submit") {
        await submitResidentRequest(detail, files, actionKey.current.key);
        setFiles([]);
      } else if (operation === "rate") {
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
    if (!detail || pending.current || !hasRequiredRequestFields({ kind: draftKind, location: draftLocation, description: draftDescription })) return;
    pending.current = true; setBusy(true); setError("");
    try {
      const edited = await apiFetch<RequestDetail>(root, { method: "PATCH", body: { expected_version: detail.version, kind: draftKind,
        text: draftDescription.trim(), location_text: draftLocation.trim(),
        premises_id: detail.premises_id, building_id: detail.building_id } });
      setDetail({ ...detail, ...edited });
      setEditing(false);
      const submitKey = crypto.randomUUID();
      actionKey.current = { operation: JSON.stringify(["submit", edited.version, reason, score]), key: submitKey };
      await submitResidentRequest(edited, files, submitKey);
      setFiles([]);
      refresh(value => value + 1);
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

  function attach(selected: File[]) {
    messageKey.current = crypto.randomUUID();
    setFiles(previous => [...previous, ...selected.map(file => ({ file }))]);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (pending.current || (!text.trim() && !files.length)) return;
    pending.current = true; setBusy(true); setError("");
    try {
      const ids: string[] = [];
      for (const item of files) ids.push(await uploadResidentFile("request", id, item));
      await apiFetch(`${root}/messages`, { method: "POST", idempotencyKey: messageKey.current,
        body: { text: text.trim(), channel: "resident", attachments: ids, source: "web" } });
      setText(""); setFiles([]); messageKey.current = crypto.randomUUID(); refresh(value => value + 1);
    } catch (reason) { setError((reason as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }

  function attachments(owner: string, type: string) {
    const files = detail?.attachments.filter(item => item.owner_id === owner && item.owner_type === type && item.status === "complete") ?? [];
    return <SavedMediaGallery fullscreen files={files} kk={kk} resolveUrl={getResidentMediaUrl} />;
  }
  const rating = detail?.rating && !detail.rating.withdrawn_at ? detail.rating.value : null;
  const canCancel = detail?.can_act_as_author && !detail.cancel_request &&
    ["new", "reviewing", "need_clarification", "in_work", "on_hold", "rework"].includes(detail.state);
  const returnSelected = decision === "return_result";
  const cancelSelected = decision === "cancel_request";
  const decisionForm = decision && <form className="resident-detail-content" onSubmit={event => { event.preventDefault(); if (decisionReason.trim()) void perform(decision); }}>
    {cancelSelected && <p>{kk
      ? "Бас тартуды сұрау үшін себебін көрсетіңіз. Өтініш тарихта сақталады."
      : "Укажите причину отмены. Обращение сохранится в истории."}</p>}
    <label className="grid gap-2">
      {returnSelected ? (kk ? "Пысықтау себебі" : "Причина возврата на доработку") : (kk ? "Себеп" : "Причина")}
      <Textarea required maxLength={3000} disabled={busy}
        value={decisionReason} onChange={event => setDecisionReason(event.target.value)} /></label>
    <div className="actions">
      <Button variant={cancelSelected ? "destructive" : "default"} disabled={busy || !decisionReason.trim()}>
        {cancelSelected ? (kk ? "Бас тартуды растау" : "Подтвердить отмену")
          : returnSelected ? (kk ? "Жіберу" : "Отправить") : (kk ? "Растау" : "Подтвердить")}
      </Button>
      <Button variant="outline" type="button" disabled={busy} onClick={() => setDecision("")}>{kk ? "Артқа" : "Назад"}</Button>
    </div>
  </form>;

  const messages = detail?.messages.filter(message => message.channel === "resident") ?? [];
  const initial = detail && detail.state !== "draft" ? messages.find(message =>
    message.author_person_id === detail.created_by &&
    (detail.open_at ? message.created_at === detail.open_at : message.text === detail.description)
  ) : undefined;
  const canReply = detail?.can_comment && !["draft", "closed", "canceled", "rejected"].includes(detail.state);
  const messageFiles = <>
    <MediaPicker kk={kk} busy={busy} onPick={attach} />
    <LocalMediaGallery fullscreen files={files.map(item => item.file)} kk={kk} busy={busy} onRemove={index => {
      messageKey.current = crypto.randomUUID();
      setFiles(previous => previous.filter((_, i) => i !== index));
    }} />
  </>;

  const KindIcon = requestKindIcons.get(detail?.kind ?? "") ?? ClipboardList;

  return <main className="resident-detail"><ResidentBack lang={lang} href="#requests" />
    <header className="resident-page-heading resident-request-heading">
      <h1>{detail?.number ?? (kk ? "Өтініш" : "Обращение")}</h1>
      {detail && detail.state !== "draft" && <div className="resident-request-status">
        <Badge variant={statusVariants.get(detail.state) ?? "secondary"}>{requestStateText(detail.state, lang)}</Badge>
        {detail.can_act_as_author && <FavoriteStar lang={lang} type="request" id={id} />}
      </div>}
      {detail && <p className="resident-record-time">
        <KindIcon size={14} aria-hidden="true" />
        <span>{[residentRequestKind(detail.kind, kk), detail.place_label].filter(Boolean).join(" · ")}</span>
      </p>}
      {detail && detail.state !== "draft" && <time className="resident-record-time" dateTime={detail.created_at}>
        <Clock size={14} aria-hidden="true" />{residentDate(detail.created_at, kk)}
      </time>}
    </header>
    {error && <Alert variant="destructive"><AlertDescription>{error}
      {loadingError && <Button variant="outline" onClick={() => { setError(""); setLoadingError(false); refresh(value => value + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    </AlertDescription></Alert>}
    {!detail && !loadingError && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обращения"} />}
    {detail && <>
      <Card><CardContent className="resident-detail-content">
        <h2>{kk ? "Сипаттама" : "Описание"}</h2>
        <p className="resident-pre-wrap">{detail.description || (kk ? "Сипаттама қосылмаған." : "Описание не добавлено.")}</p>
        {attachments(detail.id, "request")}
        {initial && attachments(initial.id, "message")}
      </CardContent></Card>
      {detail.can_act_as_author && detail.state === "draft" && (editing ?
        <ResidentRequestForm kk={kk} busy={busy} location={draftLocation} description={draftDescription} kind={draftKind}
          setLocation={setDraftLocation} setDescription={setDraftDescription} setKind={setDraftKind}
          sendOnSubmit onSubmit={updateDraft} onChange={() => undefined} onCancel={() => setEditing(false)} />
        : <div className="actions">
          <Button disabled={busy || !detail.description.trim()} onClick={() => void perform("submit")}>{kk ? "Өтініш жіберу" : "Отправить обращение"}</Button>
          <Button variant="outline" disabled={busy} onClick={() => {
            setDraftLocation(detail.location_text ?? detail.place_label); setDraftDescription(detail.description);
            setDraftKind(detail.kind ?? "request"); setEditing(true);
          }}>{kk ? "Өзгерту" : "Изменить"}</Button>
          <Button variant="outline" disabled={busy} onClick={() => {
            if (window.confirm(kk ? "Жіберілмеген өтінішті жою керек пе?" : "Удалить неотправленное обращение?")) void perform("delete_draft");
          }}>{kk ? "Жою" : "Удалить обращение"}</Button>
        </div>)}
      {detail.confirmation && <Card><CardContent className="resident-detail-content">
        <h2>{kk ? "Жұмыс нәтижесі" : "Результат работ"}</h2>
        {detail.confirmation.payload.summary && <p className="resident-pre-wrap">{detail.confirmation.payload.summary}</p>}
        {detail.can_act_as_author && detail.state === "awaiting_confirmation" && (returnSelected ? decisionForm :
          <div className="actions">
            <Button disabled={busy} onClick={() => void perform("confirm_result")}>{kk ? "Нәтижені растау" : "Подтвердить результат"}</Button>
            <Button variant="outline" disabled={busy} onClick={() => {
              setDecisionReason(""); setDecision("return_result");
            }}>{kk ? "Пысықтауға қайтару" : "Вернуть на доработку"}</Button>
          </div>)}
      </CardContent></Card>}
      {detail.can_act_as_author && detail.state === "closed" && <Card><CardContent className="resident-detail-content">
        <h2>{kk ? "Бағалау" : "Оценка"}</h2>
        {rating !== null ? <div className="flex gap-1" role="img"
          aria-label={kk ? `Баға 5-тен ${rating}` : `Оценка ${rating} из 5`}>
          {[1, 2, 3, 4, 5].map(position => <Star key={position} size={24} strokeWidth={1.5} aria-hidden="true"
            className={position <= rating ? "text-yellow-600" : "text-muted-foreground"}
            fill={position <= rating ? "#facc15" : "none"} />)}
        </div> : <form className="resident-detail-content"
          onSubmit={event => { event.preventDefault(); if (score) void perform("rate"); }}>
          <label className="grid gap-2">{kk ? "Жұмысты бағалаңыз" : "Оцените работу"}
            <ResidentSelect value={score} disabled={busy} required onChange={event => setScore(event.target.value)}>
              <option value="">{kk ? "Бағаны таңдаңыз" : "Выберите оценку"}</option>
              {[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value}</option>)}
            </ResidentSelect>
          </label>
          <Label htmlFor="request-rating-comment">{kk ? "Пікір" : "Комментарий"}</Label>
          <Textarea id="request-rating-comment" disabled={busy} maxLength={3000} value={reason} onChange={event => setReason(event.target.value)} />
          <Button disabled={busy || !score}>{kk ? "Сақтау" : "Сохранить оценку"}</Button>
        </form>}
      </CardContent></Card>}
      {detail.can_act_as_author && detail.state === "rejected" && !detail.appeal_pending && <Card><CardContent className="resident-detail-content">
        <Button variant="outline" disabled={busy} onClick={() => {
          setDecision("appeal_reject"); setDecisionReason("");
        }}>{kk ? "Шешімге шағымдану" : "Обжаловать отказ"}</Button>
        {decision === "appeal_reject" && decisionForm}
      </CardContent></Card>}
      {detail.state !== "draft" && <RequestVisits id={id} lang={lang}
        actionable={!!canReply} />}
      {(detail.state === "draft" || messages.length > 0) && <Card><CardContent className="resident-detail-content">
        <h2>{detail.state === "draft" ? (kk ? "Тіркемелер" : "Вложения") : (kk ? "Хат алмасу" : "Переписка")}</h2>
        {messages.map(message => message === initial ? <div key={message.id} className="resident-message-author text-sm text-muted-foreground">
          <span>{kk ? "Өтініш жасалды" : "Обращение создано"}</span>
          <time dateTime={message.created_at}>{residentDate(message.created_at, kk)}</time>
        </div> : <article key={message.id} className="resident-message">
          <div className="resident-message-author"><strong>{message.author_name ?? (kk ? "Қатысушы" : "Участник")}</strong>
            <time dateTime={message.created_at}>{residentDate(message.created_at, kk)}</time></div>
          <p className="resident-pre-wrap">{message.text}</p>{attachments(message.id, "message")}
        </article>)}
        {detail.state === "draft" && (detail.can_act_as_author || detail.can_comment) && messageFiles}
      </CardContent></Card>}
      {canReply && <Card><CardContent>
        <form className="resident-detail-content" onSubmit={send}>
          <h2 id="resident-message-title">{kk ? "Сіздің хабарламаңыз" : "Ваше сообщение"}</h2>
          <Textarea id="resident-message" aria-labelledby="resident-message-title" value={text} disabled={busy} maxLength={3000} onChange={event => {
            messageKey.current = crypto.randomUUID(); setText(event.target.value);
          }} />
          {messageFiles}
          <Button disabled={busy || (!text.trim() && !files.length)}>{kk ? "Жіберу" : "Отправить"}</Button>
        </form>
      </CardContent></Card>}
      {canCancel && <Card><CardContent className="resident-detail-content">
        <div className="actions justify-end">
          <Button variant="destructive" type="button" aria-expanded={cancelSelected} disabled={busy} onClick={() => {
            setDecision(cancelSelected ? "" : "cancel_request"); setDecisionReason("");
          }}>{kk ? "Жою" : "Удалить"}</Button>
        </div>
        {cancelSelected && decisionForm}
      </CardContent></Card>}
    </>}
  </main>;
}

export function hasRequiredRequestFields({ kind, location, description }: {
  kind: string;
  location: string;
  description: string;
}) {
  return Boolean(kind.trim() && location.trim() && description.trim() && description.trim().length <= 10000);
}

interface FormProps {
  kk: boolean;
  busy: boolean;
  location: string;
  description: string;
  kind: string;
  setKind: (value: string) => void;
  creating?: boolean;
  template?: RequestTemplate;
  setPremisesId?: (id: string) => void;
  sendOnSubmit?: boolean;
  files?: File[];
  setFiles?: (files: File[]) => void;
  setLocation: (value: string) => void;
  setDescription: (value: string) => void;
  onChange: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}

export function ResidentRequestForm(props: FormProps) {
  const id = useId();
  const { kk, busy, location, description, template, setLocation, setPremisesId } = props;
  const creating = props.creating ?? false;
  const hasRequiredFields = hasRequiredRequestFields(props);
  const [premises, setPremises] = useState<Premises[]>([]);
  const [place, setPlace] = useState(location ? "other" : "");
  const [checkingTemplate, setCheckingTemplate] = useState(Boolean(template));
  const [unmatched, setUnmatched] = useState(false);
  useEffect(() => {
    if (!creating) return;
    let active = true;
    void apiFetch<Overview>(premisesPath).then(value => {
      if (!active) return;
      setPremises(sortAddressRows(value.premises, "code", "kind", "number"));
      if (!template) return;
      const expected = template.location_text.trim();
      const matches = value.premises.filter(item => template.premises_id
        ? item.premises_id === template.premises_id
        : Boolean(expected) && (address(item, "ru") === expected || address(item, "kk") === expected));
      const [selected] = matches;
      if (!selected || matches.length !== 1) { setUnmatched(true); return; }
      setPlace(selected.premises_id);
      setLocation(address(selected, kk ? "kk" : "ru"));
      setPremisesId?.(selected.premises_id);
    }).catch(() => { if (active && template) setUnmatched(true); })
      .finally(() => { if (active) setCheckingTemplate(false); });
    return () => { active = false; };
  }, [creating, kk, template, setLocation, setPremisesId]);
  return <Card><CardContent>
    <form onSubmit={props.onSubmit} onChange={props.onChange} className="resident-app-stack">
      <label>{kk ? "Өтініш түрі" : "Вид обращения"}
        <ResidentSelect value={props.kind} required disabled={busy} onChange={event => props.setKind(event.target.value)}>
          <option value="">{kk ? "Таңдаңыз" : "Выберите"}</option>
          {Object.keys(requestKinds).map(kind => <option value={kind} key={kind}>{residentRequestKind(kind, kk)}</option>)}
        </ResidentSelect>
      </label>
      {props.kind === "emergency" && <Alert><AlertDescription>{kk ? "Өмірге тікелей қауіп төнсе, қоңырау шалыңыз" : "При непосредственной угрозе жизни звоните"} <a href="tel:112">112</a>.</AlertDescription></Alert>}
      {unmatched && <Alert><AlertDescription>{kk ? "Мәселе туындаған орынды қайта таңдаңыз." : "Заново выберите место, где возникла проблема."}</AlertDescription></Alert>}
      {creating && <label>{kk ? "Мәселе қай жерде туындады" : "Где возникла проблема"}
        <ResidentSelect value={place} required disabled={busy || checkingTemplate} onChange={event => {
          const value = event.target.value;
          const selected = premises.find(item => item.premises_id === value);
          setPlace(value);
          setUnmatched(false);
          setPremisesId?.(selected?.premises_id ?? "");
          props.setLocation(selected ? address(selected, kk ? "kk" : "ru") : "");
        }}>
          <option value="">{kk ? "Таңдаңыз" : "Выберите"}</option>
          {premises.map(item => <option key={item.premises_id} value={item.premises_id}>{address(item, kk ? "kk" : "ru")}</option>)}
          <option value="other">{kk ? "Басқа орын" : "Другое место"}</option>
        </ResidentSelect>
      </label>}
      {(!creating || place === "other") && <div className="grid gap-2">
        <Label htmlFor={id + "-location"}>{kk ? "Мекенжай немесе орын" : "Адрес или место"}</Label>
        <Input id={id + "-location"} required disabled={busy} value={location} onChange={event => props.setLocation(event.target.value)} />
      </div>}
      <div className="grid gap-2">
        <Label htmlFor={id + "-description"}>{kk ? "Сипаттама" : "Описание"}</Label>
        <Textarea id={id + "-description"} required disabled={busy} rows={5} maxLength={10000}
          aria-describedby={!description.trim() ? id + "-description-hint" : undefined}
          value={description} onChange={event => props.setDescription(event.target.value)} />
        {!description.trim() && <p id={id + "-description-hint"} className="text-sm text-muted-foreground">
          {kk ? "Жіберу үшін сипаттама жазыңыз." : "Чтобы отправить обращение, добавьте описание."}
        </p>}
      </div>
      {props.setFiles && <div className="resident-detail-content">
        <MediaPicker kk={kk} busy={busy} onPick={selected => props.setFiles?.([...(props.files ?? []), ...selected])} />
        <LocalMediaGallery fullscreen files={props.files ?? []} kk={kk} busy={busy}
          onRemove={index => props.setFiles?.(props.files?.filter((_, i) => i !== index) ?? [])} />
      </div>}
      <div className="actions">
        <Button type="submit" disabled={busy || !hasRequiredFields}
          aria-busy={busy}>{creating || props.sendOnSubmit ? (kk ? "Жіберу" : "Отправить") : (kk ? "Сақтау" : "Сохранить")}</Button>
        <Button variant="outline" type="button" disabled={busy} onClick={props.onCancel}>{kk ? "Бас тарту" : "Отменить"}</Button>
      </div>
    </form>
  </CardContent></Card>;
}
