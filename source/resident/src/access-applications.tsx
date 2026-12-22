import { sortAddressRows } from "../../core/src/locales/registry";
import { FavoriteForm, FavoriteList, FavoriteStar, FavoriteTabs } from "./favorites";
import type { ApplicationTemplate } from "../../core/src/domains/resident-favorites/model";
import { ResidentBack, ResidentHeading, ResidentSelect } from "./presentation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, AlertDescription, Badge, Button, Card, CardContent, LoadingPlaceholder, LocalMediaGallery, MediaPicker, SavedMediaGallery } from "@munar/ui";
import { ArrowLeft, CircleCheck, CircleX, MessageSquare, Reply, Send, TicketCheck, Undo2, UserRound, CarFront, ChevronRight, Clock, DoorOpen, Fence, MapPin, ParkingSquare, Plus, Sparkles } from "lucide-react";
import { residentDate } from "./record-date";
import { apiFetch } from "./api";
import { getResidentMediaUrl, uploadResidentFile, type ResidentFileTransfer } from "./file-transfer";
import type { ApplicationVariant } from "../../core/src/domains/access-applications/settings-catalog";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";

type Lang = "ru" | "kk";
type Kind = "gate_opening" | "permanent_vehicle" | "parking_access" | "entrance_pass" | "cleaning";
type Display = readonly [string, string];
const applicationFavorites = "#applications/favorites";
const base = "/v1/resident/access-applications";
const kinds: Record<Kind, Display> = {
  gate_opening: ["Открыть шлагбаум", "Шлагбаумды ашу"],
  permanent_vehicle: ["Постоянный доступ в ЖК", "Тұрақты көлік кіруі"],
  parking_access: ["Постоянный доступ на паркинг", "Паркингке кіру"],
  entrance_pass: ["Постоянный доступ в подъезд", "Кіреберіске рұқсаттама"],
  cleaning: ["Клининг", "Тазалау"],
};
const states: Record<string, Display> = {
  new: ["Новая", "Жаңа"], in_work: ["В работе", "Жұмыста"],
  need_clarification: ["Нужно уточнение", "Нақтылау қажет"], awaiting_confirmation: ["Ожидает подтверждения", "Растауды күтуде"],
  rework: ["На доработке", "Пысықталуда"], closed: ["Закрыта", "Жабылды"], canceled: ["Отменена", "Бас тартылды"],
  rejected: ["Отказано", "Қабылданбады"],
};
const actions: Record<string, Display> = {
  message: ["Написать", "Жазу"], answer: ["Ответить на уточнение", "Нақтылауға жауап беру"],
  confirm: ["Подтвердить результат", "Нәтижені растау"], return: ["Вернуть на доработку", "Пысықтауға қайтару"],
  cancel: ["Отменить заявку", "Өтінімнен бас тарту"], request_cancel: ["Запросить отмену", "Бас тартуды сұрау"],
};
type Item = { id: string; kind: Kind; number: string | null; state: string; variant_name?: string | null; created_at?: string; barrier_name?: string | null; target_building_name?: string | null; plate_number?: string | null };
const actionIcons = { message: MessageSquare, answer: Reply, confirm: CircleCheck, return: Undo2,
  cancel: CircleX, request_cancel: CircleX };
interface Detail extends Item {
  submitted_at?: string | null; assignee_name?: string | null;
  target_building_id?: string | null; target_building_name?: string | null;
  variant_id?: string | null; applicant_comment?: string | null;
  version: number; premises_id: string | null; barrier_id: string | null; barrier_name: string | null;
  recipient_person_id: string | null; recipient_name: string | null; entrance: string | null; plate_number: string | null;
  arrival_mode: "on_arrival" | "scheduled" | null; expected_arrival_at: string | null; track_url: string | null;
  reaction_due_at: string | null; processing_due_at?: string | null; actions: string[];
  files: { id: string; filename: string; status: string; mime?: string }[];
  messages: { id: string; text: string; author_name: string; created_at: string;
    gate_outcome?: string | null; gate_opened_at?: string | null }[];
}
interface Context {
  kinds: Kind[]; self_id: string;
  names?: Partial<Record<Kind, string>>; buildings?: { id: string; label: string }[];
  variants?: Pick<ApplicationVariant, "id" | "name" | "kind" | "comment_mode" | "track_mode">[];
  premises: { id: string; label: string; entrance?: number | null }[];
  barriers: { id: string; name: string }[];
  recipients: { id: string; full_name: string }[];
}

function uniquePlates(values: readonly unknown[]) {
  const seen = new Set<string>();
  const plates: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const plate = raw.trim();
    const key = plate.replace(/\s+/g, "").toUpperCase();
    if (!key || plate.length > 300 || seen.has(key)) continue;
    seen.add(key);
    plates.push(plate);
    if (plates.length === 20) break;
  }
  return plates;
}

const plateHistoryKey = (personId: string) => `resident:recent-plates:${personId}`;

function readPlateHistory(personId: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(plateHistoryKey(personId)) ?? "[]");
    return Array.isArray(saved) ? uniquePlates(saved) : [];
  } catch { return []; }
}

function rememberPlate(personId: string, plate: string) {
  try {
    localStorage.setItem(plateHistoryKey(personId), JSON.stringify(uniquePlates([plate, ...readPlateHistory(personId)])));
  } catch { /* The submitted application remains available in history. */ }
}

function useRecentPlates(personId: string | undefined) {
  const [history, setHistory] = useState<{ personId: string; plates: string[] }>();
  useEffect(() => {
    if (!personId) return;
    let current = true;
    setHistory({ personId, plates: readPlateHistory(personId) });
    void Promise.allSettled([false, true].map(archive =>
      apiFetch<{ items: Item[] }>(base, { query: { archive: String(archive) } })
    )).then(results => {
      if (!current) return;
      const apps = results.flatMap(result => result.status === "fulfilled" ? result.value.items ?? [] : []);
      const submitted = apps.filter(item => item.state !== "draft")
        .sort((left, right) => (right.created_at ?? "").localeCompare(left.created_at ?? ""));
      setHistory({ personId, plates: uniquePlates([
        ...readPlateHistory(personId), ...submitted.map(item => item.plate_number),
      ]) });
    });
    return () => { current = false; };
  }, [personId]);
  return history?.personId === personId ? history?.plates ?? [] : [];
}

function display(lang: Lang, value: Display) {
  return value[lang === "kk" ? 1 : 0];
}
function localDateTime(value: string) {
  const date = new Date(value);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Almaty", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function ResidentApplications({ lang, initialRoute = "" }: { lang: Lang; initialRoute?: string }) {
  const say = (ru: string, kk: string) => display(lang, [ru, kk]);
  const [archive, setArchive] = useState(initialRoute === "#applications/archive");
  const favorites = initialRoute === applicationFavorites;
  const favoriteId = initialRoute.match(/^#applications\/favorites\/([a-f0-9-]{36})$/i)?.[1];
  const [queue, setQueue] = useState<{ items: Item[]; has_more: boolean }>();
  const [id, setId] = useState(() => initialRoute.match(/^#applications\/([a-f0-9-]{36})$/i)?.[1]);
  const [card, setCard] = useState<Detail>();
  const selection = initialRoute.match(/^#applications\/new\/([a-z_]+)(?:\/([a-f0-9-]{36}))?$/i);
  const selectedKind = selection?.[1] && Object.hasOwn(kinds, selection[1]) ? selection[1] as Kind : undefined;
  const choosing = initialRoute === "#applications/new";
  const [editor, setEditor] = useState<Detail>();
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [action, setAction] = useState("");
  const [upload, setUpload] = useState<ResidentFileTransfer & { appId: string }>();
  const operation = useRef(false);
  const keys = useRef(new Map<string, string>());
  function key(scope: string) {
    let value = keys.current.get(scope);
    if (!value) { value = crypto.randomUUID(); keys.current.set(scope, value); }
    return value;
  }
  useEffect(() => {
    if (id || editor || choosing || selectedKind || favorites || favoriteId) return;
    let current = true;
    setQueue(undefined);
    void apiFetch<{ items: Item[]; has_more: boolean }>(base, { query: { archive: String(archive) } })
      .then(data => { if (current) setQueue(data); })
      .catch(e => { if (current) setError((e as Error).message); });
    return () => { current = false; };
  }, [archive, id, editor, version, choosing, selectedKind, favorites, favoriteId]);
  useEffect(() => {
    if (!id || editor) return;
    let current = true;
    void apiFetch<Detail>(`${base}/${id}`).then(data => {
      if (current) setCard(data);
    }).catch(e => { if (current) setError((e as Error).message); });
    return () => { current = false; };
  }, [id, editor, version]);
  usePageRefresh(() => refresh(v => v + 1), !busy && !editor && !action && !choosing && !selectedKind && !favorites && !favoriteId);

  function open(itemId?: string) {
    window.location.hash = itemId ? `#applications/${itemId}` : "#applications";
    setId(itemId); setCard(undefined); setEditor(undefined);
    setError(""); setAction(""); setBody(""); setUpload(undefined);
  }
  async function run(fn: () => Promise<void>, update = true) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
      if (update) refresh(v => v + 1);
    } catch (e) { setError((e as Error).message); }
    finally { operation.current = false; setBusy(false); }
  }
  async function send(kind: "submit" | "actions") {
    if (!card) return;
    const scope = `${card.id}:${card.version}:${kind}:${action}:${body}`;
    await run(async () => {
      if (kind === "submit" && upload?.appId === card.id) {
        await uploadResidentFile("access_application", card.id, upload);
      }
      await apiFetch(`${base}/${card.id}/${kind}`, {
        method: "POST", idempotencyKey: key(scope),
        body: { expected_version: card.version, ...(kind === "actions" ? { action, text: body } : {}) },
      });
      keys.current.delete(scope);
      if (kind === "submit") setUpload(undefined);
      setAction(""); setBody("");
    });
  }
  async function sendAttachment() {
    if (!card || !upload || upload.appId !== card.id) return;
    await run(async () => {
      await uploadResidentFile("access_application", card.id, upload);
      setUpload(undefined);
    });
  }
  if (choosing) return <ApplicationKinds lang={lang} />;
  if (favoriteId) return <FavoriteForm key={favoriteId} lang={lang} type="application" id={favoriteId} back={applicationFavorites}>
    {template => template.type === "application" && <ApplicationEditor lang={lang} template={template} favoriteId={favoriteId}
      onBack={preparedId => { if (preparedId) open(preparedId); else window.location.hash = applicationFavorites; }}
      onSave={itemId => open(itemId)} />}
  </FavoriteForm>;
  if (editor || selectedKind) return <ApplicationEditor lang={lang} draft={editor} initialKind={selectedKind} initialVariant={selection?.[2]}
    onBack={preparedId => {
      if (preparedId) { open(preparedId); refresh(v => v + 1); }
      else { setEditor(undefined); if (selectedKind) window.location.hash = "#applications/new"; }
    }} onSave={itemId => { open(itemId); refresh(v => v + 1); }} />;
  const status = card && display(lang, states[card.state] ?? [card.state, card.state]);
  const created = card?.submitted_at ?? card?.created_at;
  const available = (card?.actions ?? [])
    .filter((key): key is keyof typeof actionIcons => Object.hasOwn(actionIcons, key))
    .sort((a, b) => Number(b === "confirm") - Number(a === "confirm"));
  const needsText = action !== "confirm" && action !== "cancel";
  const date = (value: string) => residentDate(value, lang === "kk");
  const processTitle = say("Сейчас по процессу", "Қазіргі кезең");
  const descriptionTitle = say("Описание", "Сипаттама");
  return <main className={id ? "resident-application-detail" : undefined}>
    {id ? <>
      <button type="button" className="resident-back" onClick={() => open()}>
        <ArrowLeft size={16} aria-hidden />{say("К списку", "Тізімге")}
      </button>
      <header className="resident-application-heading">
        <div className="resident-application-title">
          <h1>{card?.number ?? say("Заявка", "Кіру өтінімі")}</h1>
          {card && card.state !== "draft" && <>
            <Badge variant="secondary">{status}</Badge>
            <FavoriteStar key={card.id} lang={lang} type="application" id={card.id} />
          </>}
        </div>
        {card && <p className="resident-record-time"><TicketCheck size={14} aria-hidden />{card.variant_name ?? display(lang, kinds[card.kind])}</p>}
        {created && <time className="resident-record-time" dateTime={created}><Clock size={14} aria-hidden />{date(created)}</time>}
        {card?.assignee_name && <p className="resident-record-time"><UserRound size={14} aria-hidden />
          {say("Исполнитель", "Орындаушы")}: {card.assignee_name}</p>}
      </header>
    </> : <ResidentHeading title={say("Заявки", "Өтінімдер")}
      description={say("Проезд, постоянные пропуска и клининг", "Кіру, тұрақты рұқсаттар және тазалау")}
      action={<Button onClick={() => { setError(""); window.location.hash = "#applications/new"; }}><Plus size={17} aria-hidden="true" />{say("Новая заявка", "Жаңа өтінім")}</Button>} />}
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {id ? <>
      {!card && !error && <LoadingPlaceholder label={say("Загрузка заявки", "Өтінім жүктелуде")} />}
      {card && <>
        {card.state !== "draft" && <Card><CardContent className="resident-detail-content resident-app-stack">
          <section aria-label={processTitle} className="resident-detail-content">
            <div className="resident-application-process">
              <h2>{processTitle}</h2><Badge variant="secondary">{status}</Badge>
            </div>
            {card.processing_due_at && <p>{say("Срок обработки", "Өңдеу мерзімі")} · {date(card.processing_due_at)}</p>}
            {card.reaction_due_at && card.reaction_due_at !== card.processing_due_at &&
              <p>{say("Срок реакции", "Жауап беру мерзімі")} · {date(card.reaction_due_at)}</p>}
            {available.length > 0 && <div className="actions">
              {available.map(key => {
                const Icon = actionIcons[key];
                return <Button key={key} type="button" variant={key === "confirm" || action === key ? "default" : "outline"}
                  disabled={busy} aria-expanded={action === key}
                  onClick={() => { setAction(action === key ? "" : key); setBody(""); }}>
                  <Icon size={16} aria-hidden />{display(lang, actions[key]!)}
                </Button>;
              })}
            </div>}
            {action && <form className="resident-detail-content" onSubmit={event => {
              event.preventDefault();
              if (!busy && (!needsText || body.trim())) void send("actions");
            }}>
              {needsText ? <label>{action === "answer" ? say("Ваш ответ", "Жауабыңыз")
                : action === "message" ? say("Ваше сообщение", "Хабарламаңыз") : say("Причина", "Себеп")}
                <textarea required value={body} onChange={e => setBody(e.target.value)} maxLength={10000} disabled={busy} />
              </label> : <p>{action === "confirm" ? say("Подтвердить результат?", "Нәтижені растайсыз ба?")
                : say("Отменить заявку?", "Өтінімнен бас тартасыз ба?")}</p>}
              <Button type="submit" disabled={busy || (needsText && !body.trim())}>
                {needsText && <Send size={16} aria-hidden />}
                {needsText ? say("Отправить", "Жіберу") : action === "confirm" ? say("Подтвердить", "Растау") : say("Да, отменить", "Иә, бас тарту")}
              </Button>
            </form>}
          </section>
        </CardContent></Card>}
        <Card><CardContent role="region" aria-label={descriptionTitle} className="resident-detail-content resident-app-stack">
        <h2>{descriptionTitle}</h2>
        {card.applicant_comment && <p className="resident-pre-wrap">{say("Комментарий", "Пікір")} — {card.applicant_comment}</p>}
        {card.target_building_name && <p>{card.target_building_name}</p>}
        {card.barrier_name && <p>{card.barrier_name}</p>}
        {card.plate_number && <p>{say("Госномер", "Мемлекеттік нөмір")} — {card.plate_number}</p>}
        {card.entrance && <p>{say("Подъезд", "Кіреберіс")} — {card.entrance}</p>}
        {card.recipient_name && <p>{say("Получатель", "Алушы")} — {card.recipient_name}</p>}
        {card.track_url && /^https?:\/\//i.test(card.track_url) && <a href={card.track_url}>{say("Открыть трек", "Бағытты ашу")}</a>}
        <SavedMediaGallery fullscreen kk={lang === "kk"} resolveUrl={getResidentMediaUrl}
          files={card.files.filter(file => file.status === "complete").map(file => ({ ...file, mime: file.mime ?? "image/*" }))} />
        {card.files.filter(file => file.status !== "complete").map(file => <p key={file.id}>
          {file.filename}{say(" · сохраняется", " · сақталуда")}
        </p>)}
        {(card.kind === "gate_opening" || card.kind === "entrance_pass") &&
          (card.state === "draft" || card.state === "new" || card.kind === "entrance_pass" &&
            ["in_work", "rework", "need_clarification"].includes(card.state)) &&
          <ApplicationImagePicker lang={lang} busy={busy} file={upload?.file}
            label={card.kind === "entrance_pass" ? say("Фотография получателя", "Алушының фотосуреті") : say("Изображение с треком", "Бағыт суреті")}
            onChange={file => setUpload(file ? { appId: card.id, file } : undefined)} />}
        {card.kind === "cleaning" && (card.state === "draft" || card.state === "new") &&
          <CleaningMediaPicker lang={lang} busy={busy} file={upload?.file}
            onChange={file => setUpload(file ? { appId: card.id, file } : undefined)} />}
        {upload && card.state !== "draft" && <Button variant="outline" disabled={busy} onClick={() => void sendAttachment()}>
          {card.kind === "cleaning" ? say("Загрузить файл", "Файлды жүктеу") : say("Загрузить изображение", "Суретті жүктеу")}
        </Button>}
        {card.state === "draft" && <div className="actions">
          <Button variant="outline" disabled={busy} onClick={() => setEditor(card)}>{say("Изменить", "Өзгерту")}</Button>
          <Button disabled={busy || card.kind === "entrance_pass" && !upload && !card.files.some(file => file.status === "complete")}
            onClick={() => void send("submit")}>{say("Отправить заявку", "Өтінімді жіберу")}</Button>
        </div>}
        </CardContent></Card>
        {card.messages.length > 0 && <Card><CardContent role="region" aria-label={say("Переписка", "Хат алмасу")} className="resident-detail-content">
          <h2>{say("Переписка", "Хат алмасу")}</h2>
          {card.messages.map(item => <article className="resident-message" key={item.id}>
            <strong>{item.author_name}</strong>
            {item.gate_opened_at && <p>{say("Шлагбаум открыт", "Шлагбаум ашылды")} · {date(item.gate_opened_at)}</p>}
            {item.gate_outcome === "not_opened" && <p>{say("Шлагбаум не открыт", "Шлагбаум ашылмады")}</p>}
            {item.text && <p className="resident-pre-wrap">{item.text}</p>}
            {item.created_at && <time dateTime={item.created_at}>{date(item.created_at)}</time>}
          </article>)}
        </CardContent></Card>}
      </>}
    </> : <>
      <FavoriteTabs lang={lang} value={favorites ? "favorites" : archive ? "archive" : "active"} onChange={value => {
        setError("");
        if (value === "favorites") window.location.hash = applicationFavorites;
        else {
          setArchive(value === "archive");
          if (favorites || initialRoute === "#applications/archive") window.location.hash = value === "archive" ? "#applications/archive" : "#applications";
        }
      }} />
      {favorites ? <FavoriteList lang={lang} type="application" href={applicationFavorites}
        kindLabel={kind => display(lang, kinds[kind as Kind] ?? ["Заявка", "Өтінім"])}
        renderSummary={(item, label) => <>
          <h2>{item.title ?? label}</h2>
          {item.object_name && <p className="resident-record-time"><MapPin size={16} aria-hidden="true" />{item.object_name}</p>}
          {item.detail && <p>{item.detail}</p>}
        </>} /> : <>
      {!queue && !error && <LoadingPlaceholder label={say("Загрузка заявок", "Өтінімдер жүктелуде")} />}
      {queue?.items.length === 0 && <p>{say("Заявок пока нет.", "Әзірге кіру өтінімдері жоқ.")}</p>}
      {error && <Button variant="outline" onClick={() => { setError(""); refresh(v => v + 1); }}>{say("Повторить", "Қайталау")}</Button>}
      <ul>{queue?.items.map(item => <li key={item.id}><a className="resident-record" href={`#applications/${item.id}`}>
        <p>{item.number ?? say("Не отправлено", "Жіберілмеген")}{item.plate_number && ` · ${item.plate_number}`}</p>
        <h2>{item.variant_name ?? display(lang, kinds[item.kind])}</h2>
        {(item.barrier_name || item.target_building_name) && <p className="resident-record-time"><MapPin size={16} aria-hidden="true" />
          {item.barrier_name ?? item.target_building_name}</p>}
        <p className="resident-record-time"><Clock size={16} aria-hidden="true" />
          {item.created_at ? <time dateTime={item.created_at}>{residentDate(item.created_at, lang === "kk")}</time>
            : say("Дата создания неизвестна", "Жасалған күні белгісіз")}</p>
        {item.state !== "draft" && <Badge variant="info-light">{display(lang, states[item.state] ?? [item.state, item.state])}</Badge>}
        <ChevronRight className="resident-record-arrow" size={19} aria-hidden="true" />
      </a></li>)}</ul>
      {queue?.has_more && <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
        const result = await apiFetch<typeof queue>(base, { query: { archive: String(archive), offset: String(queue.items.length) } });
        if (result) setQueue({ ...result, items: [...queue.items, ...result.items] });
      }, false)}>{say("Показать ещё", "Тағы көрсету")}</Button>}
      </>}
    </>}
  </main>;
}

const kindIcons = { gate_opening: Fence, permanent_vehicle: CarFront, parking_access: ParkingSquare, entrance_pass: DoorOpen, cleaning: Sparkles };

const kindGroups = [
  { id: "temporary", title: ["Временный доступ", "Уақытша кіру"], kinds: ["gate_opening"] },
  { id: "permanent", title: ["Постоянный доступ", "Тұрақты кіру"], kinds: ["permanent_vehicle", "parking_access", "entrance_pass"] },
  { id: "services", title: ["Услуги", "Қызметтер"], kinds: ["cleaning"] },
] as const;

function ApplicationKinds({ lang }: { lang: Lang }) {
  const say = (ru: string, kk: string) => display(lang, [ru, kk]);
  const [context, setContext] = useState<Context>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    void apiFetch<Context>(`${base}/context`).then(value => { if (current) setContext(value); })
      .catch((cause: Error) => { if (current) setError(cause.message); });
    return () => { current = false; };
  }, []);
  const displayedKinds = kindGroups.flatMap(group => [...group.kinds]);
  const options = [
    ...displayedKinds.map(kind => ({
      kind, id: "",
      label: kind === "gate_opening" && lang === "ru"
        ? "Заявка на открытие шлагбаума"
        : context?.names?.[kind] ?? display(lang, kinds[kind]),
      needsAssignment: !context?.kinds.includes(kind),
    })),
    ...(context?.variants ?? []).map(item => ({ kind: item.kind, label: item.name, id: item.id, needsAssignment: false })),
  ];
  return <main>
    <ResidentBack lang={lang} href="#applications" />
    <ResidentHeading title={say("Новая заявка", "Жаңа өтінім")} />
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {!context && !error && <LoadingPlaceholder label={say("Загрузка видов заявок", "Өтінім түрлері жүктелуде")} />}
    {context && <Card><CardContent className="resident-kind-picker">
      {kindGroups.map(group => {
        const entries = group.kinds.flatMap(kind => options.filter(option => option.kind === kind));
        if (!entries.length) return null;
        return <section key={group.id} className="resident-kind-group" aria-labelledby={`resident-kind-${group.id}`}>
          <h2 id={`resident-kind-${group.id}`}>{display(lang, group.title)}</h2>
          <div className="resident-kind-grid">{entries.map(({ kind, label, id, needsAssignment }) => {
            const Icon = kindIcons[kind];
            const content = <>
              <span className="resident-shortcut-icon"><Icon size={21} aria-hidden="true" /></span>
              {!needsAssignment && <ChevronRight className="resident-kind-arrow" size={18} aria-hidden="true" />}
              <strong>{label}</strong>
            </>;
            return needsAssignment
              ? <button className="resident-kind" key={kind} type="button" disabled>{content}</button>
              : <a className="resident-kind" key={id || kind} href={`#applications/new/${kind}${id ? `/${id}` : ""}`}>{content}</a>;
          })}</div>
        </section>;
      })}
    </CardContent></Card>}
  </main>;
}

function ApplicationEditor({ lang, draft, initialKind, initialVariant, template, favoriteId, onBack, onSave }: {
  lang: Lang; draft?: Detail; initialKind?: Kind; initialVariant?: string; template?: ApplicationTemplate; favoriteId?: string; onBack: (preparedId?: string) => void; onSave: (id: string) => void;
}) {
  const say = (ru: string, kk: string) => display(lang, [ru, kk]);
  const initial = draft ?? template;
  const kind = initial?.kind ?? initialKind ?? "gate_opening";
  const variantId = initial?.variant_id ?? initialVariant ?? "";
  const [comment, setComment] = useState(initial?.applicant_comment ?? "");
  const [premises, setPremises] = useState(initial?.premises_id ?? "");
  const [building, setBuilding] = useState(initial?.target_building_id ?? "");
  const [recipient, setRecipient] = useState(initial?.recipient_person_id ?? "");
  const [barrier, setBarrier] = useState(initial?.barrier_id ?? "");
  const [entrance, setEntrance] = useState(initial?.entrance ?? "");
  const [plate, setPlate] = useState(initial?.plate_number ?? "");
  const [scheduled, setScheduled] = useState(initial?.arrival_mode === "scheduled");
  const [arrival, setArrival] = useState(initial?.expected_arrival_at ? localDateTime(initial.expected_arrival_at) : "");
  const [track, setTrack] = useState(draft?.track_url ?? "");
  const [context, setContext] = useState<Context>();
  const [templateChanged, setTemplateChanged] = useState(Boolean(template?.arrival_mode === "scheduled" && !template.expected_arrival_at));
  const [contextFailed, setContextFailed] = useState(false);
  const [plateOwner, setPlateOwner] = useState<string>();
  const usesPlate = kind !== "entrance_pass" && kind !== "cleaning";
  const recentPlates = useRecentPlates(usesPlate ? plateOwner : undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const prepared = useRef<{ id: string; version: number; fingerprint: string; recipient?: string; submitKey: string }>();
  const inFlight = useRef(false);
  const [photo, setPhoto] = useState<ResidentFileTransfer>();
  const photoNeeded = kind === "entrance_pass" && (!draft?.files.some(file => file.status === "complete") ||
    Boolean(recipient && recipient !== draft.recipient_person_id));
  useEffect(() => {
    let current = true;
    setContext(undefined);
    setContextFailed(false);
    void apiFetch<Context>(`${base}/context`, { query: { kind, premises_id: premises, target_building_id: building, ...(variantId ? { variant_id: variantId } : {}) } })
      .then(value => {
        if (current) {
          setContext({
            ...value,
            premises: sortAddressRows(value.premises, "label"),
            buildings: value.buildings && sortAddressRows(value.buildings, "label"),
            barriers: sortAddressRows(value.barriers, "name"),
          });
          setPlateOwner(value.self_id);
        }
      })
      .catch(e => { if (current) { setError((e as Error).message); setContextFailed(true); } });
    return () => { current = false; };
  }, [kind, premises, building, variantId]);
  const [variants, setVariants] = useState<NonNullable<Context["variants"]>>([]);
  useEffect(() => { if (context?.variants) setVariants(context.variants); }, [context]);
  const variant = variants.find(item => item.id === variantId);
  const needsAssignment = !variantId && !!context && !context.kinds.includes(kind);
  const usesBuilding = kind === "cleaning" || kind === "entrance_pass" && !variantId;
  const fieldsReady = (!variantId || !!variant) && (!usesBuilding || !!building);
  const usesPremises = !usesBuilding && (kind !== "gate_opening" || !!variantId);
  const usesBarrier = kind === "gate_opening" || kind === "permanent_vehicle" && !variantId;
  const usesRecipient = kind !== "gate_opening" && kind !== "cleaning";
  const invalidPremises = usesPremises && !!premises && !context?.premises.some(item => item.id === premises);
  const invalidBuilding = usesBuilding && !!building && !context?.buildings?.some(item => item.id === building);
  const invalidBarrier = usesBarrier && !!barrier && !context?.barriers.some(item => item.id === barrier);
  const invalidRecipient = usesRecipient && !!recipient && !context?.recipients.some(item => item.id === recipient);
  const invalidTemplate = Boolean(template && context && (invalidPremises || invalidBuilding || invalidBarrier || invalidRecipient));
  useEffect(() => {
    if (!invalidTemplate) return;
    if (invalidPremises) setPremises("");
    if (invalidBuilding) setBuilding("");
    if (invalidBarrier) setBarrier("");
    if (invalidRecipient) setRecipient("");
    setTemplateChanged(true);
  }, [invalidTemplate, invalidPremises, invalidBuilding, invalidBarrier, invalidRecipient]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!context || inFlight.current || !fieldsReady || needsAssignment || invalidTemplate || (photoNeeded && !photo)) return;
    if (template && kind === "gate_opening" && scheduled && !(Date.parse(`${arrival}:00+05:00`) > Date.now())) {
      setArrival("");
      setTemplateChanged(true);
      return;
    }
    inFlight.current = true;
    setBusy(true); setError("");
    const fields = {
      kind,
      ...(usesPremises && { premises_id: premises }),
      ...(usesBuilding && { target_building_id: building }),
      ...(usesBarrier && { barrier_id: barrier }),
      ...(kind === "cleaning" && { applicant_comment: comment.trim() || null }),
      ...(kind === "gate_opening" && { applicant_comment: comment.trim() }),
      ...(variant && { variant_id: variant.id, applicant_comment: variant.comment_mode === "hidden" ? null : comment.trim() }),
      ...(kind === "gate_opening" ? { arrival_mode: scheduled ? "scheduled" : "on_arrival",
        expected_arrival_at: scheduled ? `${arrival}:00+05:00` : null, track_url: variant?.track_mode === "hidden" ? null : track.trim() } : {}),
      ...(usesPlate ? { plate_number: plate.trim() }
        : variantId && kind === "entrance_pass" ? { entrance: String(context.premises.find(item => item.id === premises)?.entrance ?? entrance.trim()) } : {}),
      ...(kind !== "gate_opening" && kind !== "cleaning" ? { recipient_person_id: recipient || context.self_id } : {}),
    };
    const fingerprint = JSON.stringify(fields);
    try {
      if (prepared.current?.fingerprint !== fingerprint) {
        const current = prepared.current ?? draft;
        const payload = { ...fields, expected_version: current?.version };
        const writeFingerprint = JSON.stringify([current?.id, payload]);
        if (request.current?.fingerprint !== writeFingerprint) {
          request.current = { fingerprint: writeFingerprint, key: crypto.randomUUID() };
        }
        const saved = await apiFetch<{ id: string; version: number }>(current ? `${base}/${current.id}` : `${base}/drafts`, {
          method: current ? "PATCH" : "POST", body: payload, idempotencyKey: request.current.key,
        });
        if (photo && prepared.current && prepared.current.recipient !== fields.recipient_person_id) {
          photo.id = undefined;
          photo.uploaded = false;
          photo.completed = false;
        }
        prepared.current = { ...saved, fingerprint, recipient: fields.recipient_person_id, submitKey: crypto.randomUUID() };
      }
      const saved = prepared.current;
      if (photo) await uploadResidentFile("access_application", saved.id, photo);
      await apiFetch(`${base}/${saved.id}/submit`, {
        method: "POST", idempotencyKey: saved.submitKey, body: { expected_version: saved.version },
      });
      if (usesPlate && plate.trim()) rememberPlate(context.self_id, plate);
      onSave(saved.id);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const knownEntrance = context?.premises.find(item => item.id === premises)?.entrance;
  return <main>
    <ResidentBack lang={lang} onClick={() => onBack(prepared.current?.id)} disabled={busy} />
    <ResidentHeading title={say("Параметры заявки", "Өтінім параметрлері")}
      description={variant?.name ?? context?.names?.[kind] ?? display(lang, kinds[kind])} />
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {templateChanged && <Alert><AlertDescription>{say("Уточните поля, которые больше нельзя использовать.", "Енді қолданылмайтын өрістерді нақтылаңыз.")}</AlertDescription></Alert>}
    {!!favoriteId && (needsAssignment || contextFailed || (!!context && !fieldsReady)) &&
      <FavoriteStar lang={lang} type="application" id={favoriteId} />}
    {needsAssignment && <Alert><AlertDescription>{say("Для этого вида заявки ещё не назначен дежурный.", "Бұл өтінім түріне кезекші әлі тағайындалмаған.")}</AlertDescription></Alert>}
    <Card><CardContent><form className="resident-app-stack" onSubmit={event => void save(event)}>
      {usesPremises && <label>{kind === "parking_access" ? say("Парковочное место", "Тұрақ орны") : say("Помещение", "Үй-жай")}
        <ResidentSelect value={premises} required disabled={busy} onChange={event => { setPremises(event.target.value); setRecipient(""); }}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.premises.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </ResidentSelect>
      </label>}
      {usesBuilding && <label>{say("Здание", "Ғимарат")}
        <ResidentSelect value={building} required disabled={busy} onChange={event => { setBuilding(event.target.value); setRecipient(""); }}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.buildings?.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </ResidentSelect>
      </label>}
      {usesBarrier && <label>{say("Ограждение", "Қоршау")}
        <ResidentSelect value={barrier} required disabled={busy} onChange={e => setBarrier(e.target.value)}>
          <option value="">{say("Выберите ограждение", "Қоршауды таңдаңыз")}</option>
          {context?.barriers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </ResidentSelect>
      </label>}
      {usesPlate && <div className="grid gap-2">
        <label>{say("Госномер", "Мемлекеттік нөмір")}
          <input required maxLength={300} placeholder="217 ABC 02" disabled={busy} value={plate} onChange={e => setPlate(e.target.value)} />
        </label>
        {recentPlates.length > 0 && <ResidentSelect
          aria-label={say("Ранее использованные госномера", "Бұрын қолданылған мемлекеттік нөмірлер")}
          value="" disabled={busy} onChange={event => setPlate(event.target.value)}>
          <option value="" disabled>{say("Выберите ранее использованный номер", "Бұрын қолданылған нөмірді таңдаңыз")}</option>
          {recentPlates.map(number => <option key={number} value={number}>{number}</option>)}
        </ResidentSelect>}
      </div>}
      {kind === "gate_opening" && <>
        <label>{say("Когда открыть", "Қашан кіру қажет")}
          <ResidentSelect value={scheduled ? "later" : "now"} disabled={busy} onChange={e => setScheduled(e.target.value === "later")}>
            <option value="now">{say("По прибытии", "Келгенде")}</option>
            <option value="later">{say("Заранее", "Алдын ала")}</option>
          </ResidentSelect>
        </label>
        {scheduled && <label>{say("Дата и время приезда по Алматы", "Алматы уақытымен келетін күн мен уақыт")}
          <input type="datetime-local" required disabled={busy} value={arrival} onChange={e => setArrival(e.target.value)} />
        </label>}
        {variant?.track_mode !== "hidden" && <label>{variant?.track_mode === "required" ? say("Ссылка на отслеживание", "Бағыт сілтемесі") : say("Ссылка на отслеживание (необязательно)", "Бағыт сілтемесі (міндетті емес)")}
          <input type="url" required={variant?.track_mode === "required"} disabled={busy} value={track} onChange={e => setTrack(e.target.value)} />
        </label>}
      </>}
      {(kind !== "gate_opening" && kind !== "cleaning") && <label>{say("Получатель", "Алушы")}
        <ResidentSelect value={recipient || (template ? "" : context?.self_id ?? "")} required disabled={busy} onChange={event => setRecipient(event.target.value)}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.recipients.map(item => <option key={item.id} value={item.id}>
            {item.id === context.self_id ? say("Для себя", "Өзім үшін") : item.full_name}</option>)}
        </ResidentSelect>
      </label>}
      {kind === "entrance_pass" && variantId ? <label>{say("Подъезд", "Кіреберіс")}
        <input value={knownEntrance ?? entrance} disabled={busy || knownEntrance != null}
          maxLength={300} required onChange={e => setEntrance(e.target.value)} />
      </label> : null}
      {kind === "cleaning" && <label>{say("Описание (необязательно)", "Сипаттама (міндетті емес)")}
        <textarea maxLength={10000} value={comment} disabled={busy} onChange={e => setComment(e.target.value)} />
      </label>}
      {(variant ? variant.comment_mode !== "hidden" : kind === "gate_opening") && <label>
        {variant?.comment_mode === "required" ? say("Комментарий", "Пікір") : say("Комментарий (необязательно)", "Пікір (міндетті емес)")}
        <textarea required={variant?.comment_mode === "required"} maxLength={1000} value={comment}
          disabled={busy} onChange={e => setComment(e.target.value)} />
      </label>}
      {kind === "cleaning" && <CleaningMediaPicker lang={lang} busy={busy} file={photo?.file}
        onChange={file => setPhoto(file ? { file } : undefined)} />}
      {(kind === "gate_opening" || kind === "entrance_pass") &&
        <ApplicationImagePicker lang={lang} busy={busy} file={photo?.file}
          label={kind === "entrance_pass" ? say("Фотография получателя", "Алушының фотосуреті")
            : say("Изображение с треком (необязательно)", "Бағыт суреті (міндетті емес)")}
          onChange={file => setPhoto(file ? { file } : undefined)} />}
      <div className="actions">
        <Button type="submit" disabled={busy || !context || !fieldsReady || needsAssignment || invalidTemplate || (photoNeeded && !photo)}>{say("Отправить заявку", "Өтінімді жіберу")}</Button>
        <Button variant="outline" type="button" disabled={busy} onClick={() => onBack(prepared.current?.id)}>{say("Отменить", "Бас тарту")}</Button>
      </div>
    </form></CardContent></Card>
  </main>;
}


function CleaningMediaPicker({ lang, busy, file, onChange }: {
  lang: Lang; busy: boolean; file?: File; onChange: (file?: File) => void;
}) {
  const kk = lang === "kk";
  return <>
    <label>{kk ? "Фото немесе бейне (міндетті емес)" : "Фото или видео (необязательно)"}
      <input type="file" accept="image/*,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" disabled={busy}
        onChange={event => {
          const selected = event.currentTarget.files?.[0];
          if (selected) onChange(selected);
          event.currentTarget.value = "";
        }} />
    </label>
    <LocalMediaGallery fullscreen files={file ? [file] : []} kk={kk} busy={busy} onRemove={() => onChange()} />
  </>;
}

function ApplicationImagePicker({ lang, busy, file, label, onChange }: {
  lang: Lang; busy: boolean; file?: File; label: string; onChange: (file?: File) => void;
}) {
  const kk = lang === "kk";
  const [invalid, setInvalid] = useState(false);
  return <fieldset className="resident-detail-content resident-application-image">
    <legend className="font-semibold">{label}</legend>
    <MediaPicker kk={kk} busy={busy} imageOnly onPick={([selected]) => {
      if (!selected) return;
      const image = selected.type.startsWith("image/") || (!selected.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(selected.name));
      setInvalid(!image);
      if (image) onChange(selected);
    }} />
    {invalid && <p role="alert">{kk ? "Суретті таңдаңыз." : "Выберите изображение."}</p>}
    <LocalMediaGallery fullscreen files={file ? [file] : []} kk={kk} busy={busy}
      onRemove={() => { onChange(); setInvalid(false); }} />
  </fieldset>;
}
