import { useEffect, useRef, useState, type FormEvent } from "react";
import { Alert, AlertDescription, Button, Card, CardContent, LoadingPlaceholder } from "@munar/ui";
import { apiFetch } from "../../admin/src/lib/api";
import type { ApplicationVariant } from "../../core/src/domains/access-applications/settings-catalog";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";

type Lang = "ru" | "kk";
type Kind = "gate_opening" | "permanent_vehicle" | "parking_access" | "entrance_pass" | "cleaning";
type Display = readonly [string, string];
const base = "/v1/resident/access-applications";
const kinds: Record<Kind, Display> = {
  gate_opening: ["Открыть шлагбаум", "Шлагбаумды ашу"],
  permanent_vehicle: ["Постоянный проезд", "Тұрақты көлік кіруі"],
  parking_access: ["Доступ на паркинг", "Паркингке кіру"],
  entrance_pass: ["Пропуск в подъезд", "Кіреберіске рұқсаттама"],
  cleaning: ["Клининг", "Тазалау"],
};
const states: Record<string, Display> = {
  draft: ["Черновик", "Нобай"], new: ["Новая", "Жаңа"], in_work: ["В работе", "Жұмыста"],
  need_clarification: ["Нужно уточнение", "Нақтылау қажет"], awaiting_confirmation: ["Ожидает подтверждения", "Растауды күтуде"],
  rework: ["На доработке", "Пысықталуда"], closed: ["Закрыта", "Жабылды"], canceled: ["Отменена", "Бас тартылды"],
  rejected: ["Отказано", "Қабылданбады"],
};
const actions: Record<string, Display> = {
  message: ["Написать", "Жазу"], answer: ["Ответить на уточнение", "Нақтылауға жауап беру"],
  confirm: ["Подтвердить результат", "Нәтижені растау"], return: ["Вернуть на доработку", "Пысықтауға қайтару"],
  cancel: ["Отменить заявку", "Өтінімнен бас тарту"], request_cancel: ["Запросить отмену", "Бас тартуды сұрау"],
};
type Item = { id: string; kind: Kind; number: string | null; state: string; variant_name?: string | null };
interface Detail extends Item {
  target_building_id?: string | null; target_building_name?: string | null;
  variant_id?: string | null; applicant_comment?: string | null;
  version: number; premises_id: string | null; barrier_id: string | null; barrier_name: string | null;
  recipient_person_id: string | null; recipient_name: string | null; entrance: string | null; plate_number: string | null;
  arrival_mode: "on_arrival" | "scheduled" | null; expected_arrival_at: string | null; track_url: string | null;
  reaction_due_at: string | null; processing_due_at?: string | null; actions: string[];
  files: { id: string; filename: string; status: string }[];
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

export function ResidentApplications({ lang }: { lang: Lang }) {
  const say = (ru: string, kk: string) => display(lang, [ru, kk]);
  const [archive, setArchive] = useState(false);
  const [queue, setQueue] = useState<{ items: Item[]; has_more: boolean }>();
  const [id, setId] = useState<string>();
  const [card, setCard] = useState<Detail>();
  const [editor, setEditor] = useState<"new" | Detail>();
  const [version, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [action, setAction] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [upload, setUpload] = useState<{ appId: string; file: File; id?: string; written?: boolean }>();
  const operation = useRef(false);
  const keys = useRef(new Map<string, string>());
  function key(scope: string) {
    let value = keys.current.get(scope);
    if (!value) { value = crypto.randomUUID(); keys.current.set(scope, value); }
    return value;
  }
  useEffect(() => {
    if (id || editor) return;
    let current = true;
    setQueue(undefined);
    void apiFetch<{ items: Item[]; has_more: boolean }>(base, { query: { archive: String(archive) } })
      .then(data => { if (current) setQueue(data); })
      .catch(e => { if (current) setError((e as Error).message); });
    return () => { current = false; };
  }, [archive, id, editor, version]);
  useEffect(() => {
    if (!id || editor) return;
    let current = true;
    void apiFetch<Detail>(`${base}/${id}`).then(data => {
      if (current) setCard(data);
    }).catch(e => { if (current) setError((e as Error).message); });
    return () => { current = false; };
  }, [id, editor, version]);
  usePageRefresh(() => refresh(v => v + 1), !busy && !editor && !action);

  function open(itemId?: string) {
    setId(itemId); setCard(undefined); setEditor(undefined);
    setError(""); setAction(""); setBody(""); setFileUrl(""); setUpload(undefined);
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
      await apiFetch(`${base}/${card.id}/${kind}`, {
        method: "POST", idempotencyKey: key(scope),
        body: { expected_version: card.version, ...(kind === "actions" ? { action, text: body } : {}) },
      });
      keys.current.delete(scope);
      setAction(""); setBody("");
    });
  }
  async function sendAttachment() {
    if (!card || !upload || upload.appId !== card.id) return;
    const selected = upload;
    await run(async () => {
      let fileId = selected.id;
      if (!fileId) {
        const prepared = await apiFetch<{ attachment_id: string }>("/v1/files/upload-url", {
          method: "POST", body: { owner_type: "access_application", owner_id: selected.appId,
            filename: selected.file.name, size: selected.file.size, mime: selected.file.type },
        });
        fileId = prepared.attachment_id;
        setUpload({ ...selected, id: fileId });
      }
      if (!selected.written) {
        if (selected.id) await apiFetch(`/v1/files/${fileId}/retry`, { method: "POST" });
        await apiFetch(`/v1/files/${fileId}/upload`, { method: "POST", file: selected.file });
        setUpload({ ...selected, id: fileId, written: true });
      }
      await apiFetch(`/v1/files/${fileId}/complete`, { method: "POST" });
      setUpload(undefined);
    });
  }
  if (editor) return <ApplicationEditor lang={lang} draft={editor === "new" ? undefined : editor}
    onBack={() => setEditor(undefined)} onSave={itemId => { open(itemId); refresh(v => v + 1); }} />;
  return <main>
    <h1>{card?.number ?? (id ? say("Заявка", "Кіру өтінімі") : say("Мои заявки", "Менің кіру өтінімдерім"))}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {id ? <>
      <Button variant="outline" onClick={() => open()}>{say("К списку", "Тізімге")}</Button>
      {!card && !error && <LoadingPlaceholder label={say("Загрузка заявки", "Өтінім жүктелуде")} />}
      {card && <Card><CardContent className="resident-app-stack">
        <h2>{card.variant_name ?? display(lang, kinds[card.kind])}</h2>
        <p>{display(lang, states[card.state] ?? [card.state, card.state])}</p>
        {card.applicant_comment && <p>{say("Комментарий", "Пікір")} — {card.applicant_comment}</p>}
        {card.target_building_name && <p>{card.target_building_name}</p>}
        {card.barrier_name && <p>{card.barrier_name}</p>}
        {card.plate_number && <p>{say("Госномер", "Мемлекеттік нөмір")} — {card.plate_number}</p>}
        {card.entrance && <p>{say("Подъезд", "Кіреберіс")} — {card.entrance}</p>}
        {card.recipient_name && <p>{say("Получатель", "Алушы")} — {card.recipient_name}</p>}
        {card.processing_due_at && <p>{say("Срок обработки по Алматы", "Алматы уақытымен өңдеу мерзімі")} — {localDateTime(card.processing_due_at).replace("T", " ")}</p>}
        {card.reaction_due_at && card.reaction_due_at !== card.processing_due_at && <p>{say("Срок реакции по Алматы", "Алматы уақытымен әрекет ету мерзімі")} — {localDateTime(card.reaction_due_at).replace("T", " ")}</p>}
        {card.track_url && /^https?:\/\//i.test(card.track_url) && <a href={card.track_url}>{say("Открыть трек", "Бағытты ашу")}</a>}
        {card.files.map(file => <Button key={file.id} variant="outline" disabled={busy || file.status !== "complete"}
          onClick={() => void run(async () => setFileUrl((await apiFetch<{url: string}>(`/v1/files/${file.id}/url`)).url), false)}>
          {file.filename}{file.status === "complete" ? "" : say(" · сохраняется", " · сақталуда")}
        </Button>)}
        {fileUrl && <a href={fileUrl}>{say("Открыть вложение", "Тіркемені ашу")}</a>}
        {(card.kind === "gate_opening" || card.kind === "entrance_pass" || card.kind === "cleaning") &&
          (card.state === "draft" || card.state === "new" || card.kind === "entrance_pass" &&
            ["in_work", "rework", "need_clarification"].includes(card.state)) && <label>
            {card.kind === "entrance_pass" ? say("Фотография получателя", "Алушының фотосуреті")
              : card.kind === "cleaning" ? say("Фото или видео (необязательно)", "Фото немесе бейне (міндетті емес)")
              : say("Изображение с треком", "Бағыт суреті")}
            <input type="file" accept={card.kind === "cleaning" ? "image/*,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" : "image/*"} disabled={busy} onChange={e => {
              const file = e.currentTarget.files?.[0];
              setUpload(file ? { appId: card.id, file } : undefined);
            }} />
          </label>}
        {upload && <Button variant="outline" disabled={busy} onClick={() => void sendAttachment()}>{card.kind === "cleaning" ? say("Загрузить файл", "Файлды жүктеу") : say("Загрузить изображение", "Суретті жүктеу")}</Button>}
        {card.state === "draft" && <div className="actions">
          <Button variant="outline" disabled={busy} onClick={() => setEditor(card)}>{say("Изменить черновик", "Нобайды өзгерту")}</Button>
          <Button disabled={busy || !!upload || card.kind === "entrance_pass" && !card.files.length}
            onClick={() => void send("submit")}>{say("Отправить заявку", "Өтінімді жіберу")}</Button>
        </div>}
        {card.messages.length > 0 && <section aria-label={say("Переписка", "Хат алмасу")}>
          <h3>{say("Переписка", "Хат алмасу")}</h3>
          {card.messages.map(item => <article key={item.id}><strong>{item.author_name}</strong>
            {item.gate_opened_at && <p>{say("Шлагбаум открыт", "Шлагбаум ашылды")} · {localDateTime(item.gate_opened_at).replace("T"," ")}</p>}
            {item.gate_outcome === "not_opened" && <p>{say("Шлагбаум не открыт", "Шлагбаум ашылмады")}</p>}
            {item.text && <p>{item.text}</p>}
          </article>)}
        </section>}
        {card.actions.length > 0 && <label>{say("Действие", "Әрекет")}
          <select value={action} onChange={e => { setAction(e.target.value); setBody(""); }} disabled={busy}>
            <option value="">{say("Выберите действие", "Әрекетті таңдаңыз")}</option>
            {card.actions.filter(value => value in actions).map(value =>
              <option key={value} value={value}>{display(lang, actions[value]!)}</option>)}
          </select>
        </label>}
        {action && <>
          {action !== "confirm" && action !== "cancel" && <label>{say("Сообщение или причина", "Хабарлама немесе себеп")}
            <textarea value={body} onChange={e => setBody(e.target.value)} maxLength={10000} disabled={busy} />
          </label>}
          <Button disabled={busy || (!body.trim() && action !== "confirm" && action !== "cancel")}
            onClick={() => void send("actions")}>{display(lang, actions[action]!)}</Button>
        </>}
      </CardContent></Card>}
    </> : <>
      <div className="actions">
        <Button onClick={() => { setError(""); setEditor("new"); }}>{say("Новая заявка", "Жаңа кіру өтінімі")}</Button>
        <Button variant="outline" aria-pressed={archive} onClick={() => { setError(""); setArchive(v => !v); }}>
          {archive ? say("Показать активные", "Белсенділерін көрсету") : say("Архив", "Мұрағат")}
        </Button>
      </div>
      {!queue && !error && <LoadingPlaceholder label={say("Загрузка заявок", "Өтінімдер жүктелуде")} />}
      {queue?.items.length === 0 && <p>{say("Заявок пока нет.", "Әзірге кіру өтінімдері жоқ.")}</p>}
      {error && <Button variant="outline" onClick={() => { setError(""); refresh(v => v + 1); }}>{say("Повторить", "Қайталау")}</Button>}
      <ul>{queue?.items.map(item => <li key={item.id}><Button variant="outline" onClick={() => open(item.id)}>
        {item.number ?? display(lang, states.draft!)} · {item.variant_name ?? display(lang, kinds[item.kind])} · {display(lang, states[item.state] ?? [item.state, item.state])}
      </Button></li>)}</ul>
      {queue?.has_more && <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
        const result = await apiFetch<typeof queue>(base, { query: { archive: String(archive), offset: String(queue.items.length) } });
        if (result) setQueue({ ...result, items: [...queue.items, ...result.items] });
      }, false)}>{say("Показать ещё", "Тағы көрсету")}</Button>}
    </>}
  </main>;
}

function ApplicationEditor({ lang, draft, onBack, onSave }: {
  lang: Lang; draft?: Detail; onBack: () => void; onSave: (id: string) => void;
}) {
  const say = (ru: string, kk: string) => display(lang, [ru, kk]);
  const [kind, setKind] = useState<Kind>(draft?.kind ?? "gate_opening");
  const [variantId, setVariantId] = useState(draft?.variant_id ?? "");
  const [comment, setComment] = useState(draft?.applicant_comment ?? "");
  const [premises, setPremises] = useState(draft?.premises_id ?? "");
  const [building, setBuilding] = useState(draft?.target_building_id ?? "");
  const [recipient, setRecipient] = useState(draft?.recipient_person_id ?? "");
  const [barrier, setBarrier] = useState(draft?.barrier_id ?? "");
  const [entrance, setEntrance] = useState(draft?.entrance ?? "");
  const [plate, setPlate] = useState(draft?.plate_number ?? "");
  const [scheduled, setScheduled] = useState(draft?.arrival_mode === "scheduled");
  const [arrival, setArrival] = useState(draft?.expected_arrival_at ? localDateTime(draft.expected_arrival_at) : "");
  const [track, setTrack] = useState(draft?.track_url ?? "");
  const [context, setContext] = useState<Context>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  useEffect(() => {
    let current = true;
    setContext(undefined);
    void apiFetch<Context>(`${base}/context`, { query: { kind, premises_id: premises, target_building_id: building, ...(variantId ? { variant_id: variantId } : {}) } })
      .then(value => { if (current) setContext(value); })
      .catch(e => { if (current) setError((e as Error).message); });
    return () => { current = false; };
  }, [kind, premises, building, variantId]);
  const [variants, setVariants] = useState<NonNullable<Context["variants"]>>([]);
  useEffect(() => { if (context?.variants) setVariants(context.variants); }, [context]);
  const variant = variants.find(item => item.id === variantId);
  const usesBuilding = kind === "cleaning" || kind === "entrance_pass" && !variantId;
  const fieldsReady = (!variantId || !!variant) && (!usesBuilding || !!building);
  const usesPremises = !usesBuilding && (kind !== "gate_opening" || !!variantId);
  const usesBarrier = kind === "gate_opening" || kind === "permanent_vehicle" && !variantId;
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!context || busy || !fieldsReady) return;
    setBusy(true); setError("");
    const fields = {
      kind, expected_version: draft?.version,
      ...(usesPremises && { premises_id: premises }),
      ...(usesBuilding && { target_building_id: building }),
      ...(usesBarrier && { barrier_id: barrier }),
      ...(kind === "cleaning" && { applicant_comment: comment.trim() || null }),
      ...(variant && { variant_id: variant.id, applicant_comment: variant.comment_mode === "hidden" ? null : comment.trim() }),
      ...(kind === "gate_opening" ? { arrival_mode: scheduled ? "scheduled" : "on_arrival",
        expected_arrival_at: scheduled ? `${arrival}:00+05:00` : null, track_url: variant?.track_mode === "hidden" ? null : track.trim() } : {}),
      ...(kind !== "entrance_pass" && kind !== "cleaning" ? { plate_number: plate.trim() }
        : variantId && kind === "entrance_pass" ? { entrance: entrance.trim() } : {}),
      ...(kind !== "gate_opening" && kind !== "cleaning" ? { recipient_person_id: recipient || context.self_id } : {}),
    };
    const fingerprint = JSON.stringify(fields);
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const saved = await apiFetch<{ id: string }>(draft ? `${base}/${draft.id}` : `${base}/drafts`, {
        method: draft ? "PATCH" : "POST", body: fields, idempotencyKey: request.current.key,
      });
      onSave(saved.id);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const knownEntrance = context?.premises.find(item => item.id === premises)?.entrance;
  return <main>
    <h1>{draft ? say("Изменить черновик", "Нобайды өзгерту") : say("Новая заявка", "Жаңа кіру өтінімі")}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    <form className="resident-app-stack" onSubmit={event => void save(event)}>
      <label>{say("Вид заявки", "Өтінім түрі")}
        <select value={variantId || kind} disabled={busy || !!draft} onChange={event => {
          const selected = variants.find(item => item.id === event.target.value);
          setKind(selected?.kind ?? event.target.value as Kind);
          setVariantId(selected?.id ?? "");
          setPremises(""); setBuilding(""); setRecipient(""); setEntrance(""); setBarrier(""); setTrack(""); setComment("");
        }}>
          {[...new Set(context?.kinds ?? [kind])].map(value => <option key={value} value={value}>{context?.names?.[value] ?? display(lang, kinds[value])}</option>)}
          {variants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          {variantId && !variant && draft?.variant_name && <option value={variantId}>{draft.variant_name}</option>}
        </select>
      </label>
      {usesPremises && <label>{kind === "parking_access" ? say("Парковочное место", "Тұрақ орны") : say("Помещение", "Үй-жай")}
        <select value={premises} required disabled={busy} onChange={event => { setPremises(event.target.value); setRecipient(""); }}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.premises.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select>
      </label>}
      {usesBuilding && <label>{say("Здание", "Ғимарат")}
        <select value={building} required disabled={busy} onChange={event => { setBuilding(event.target.value); setRecipient(""); }}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.buildings?.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
        </select>
      </label>}
      {usesBarrier && <label>{variant ? say("Ограждение", "Қоршау") : say("Шлагбаум", "Шлагбаум")}
        <select value={barrier} required disabled={busy} onChange={e => setBarrier(e.target.value)}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.barriers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
      {kind === "gate_opening" && <>
        <label>{say("Когда нужен проезд", "Қашан кіру қажет")}
          <select value={scheduled ? "later" : "now"} disabled={busy} onChange={e => setScheduled(e.target.value === "later")}>
            <option value="now">{say("Уже подъехал", "Келіп тұрмын")}</option>
            <option value="later">{say("Заранее", "Алдын ала")}</option>
          </select>
        </label>
        {scheduled && <label>{say("Дата и время приезда по Алматы", "Алматы уақытымен келетін күн мен уақыт")}
          <input type="datetime-local" required disabled={busy} value={arrival} onChange={e => setArrival(e.target.value)} />
        </label>}
        {variant?.track_mode !== "hidden" && <label>{say("Ссылка на трек", "Бағыт сілтемесі")}
          <input type="url" required={variant?.track_mode === "required"} disabled={busy} value={track} onChange={e => setTrack(e.target.value)} />
        </label>}
      </>}
      {(kind !== "gate_opening" && kind !== "cleaning") && <label>{say("Получатель", "Алушы")}
        <select value={recipient || context?.self_id || ""} required disabled={busy} onChange={event => setRecipient(event.target.value)}>
          <option value="">{say("Выберите", "Таңдаңыз")}</option>
          {context?.recipients.map(item => <option key={item.id} value={item.id}>
            {item.id === context.self_id ? say("Для себя", "Өзім үшін") : item.full_name}</option>)}
        </select>
      </label>}
      {kind === "entrance_pass" && variantId ? <label>{say("Подъезд", "Кіреберіс")}
        <input value={knownEntrance ?? entrance} disabled={busy || knownEntrance != null}
          maxLength={300} required onChange={e => setEntrance(e.target.value)} />
      </label> : kind !== "entrance_pass" && kind !== "cleaning" && <label>{say("Госномер", "Мемлекеттік нөмір")}
        <input required maxLength={300} disabled={busy} value={plate} onChange={e => setPlate(e.target.value)} />
      </label>}
      {kind === "cleaning" && <label>{say("Описание (необязательно)", "Сипаттама (міндетті емес)")}
        <textarea maxLength={10000} value={comment} disabled={busy} onChange={e => setComment(e.target.value)} />
      </label>}
      {variant && variant.comment_mode !== "hidden" && <label>{say("Комментарий", "Пікір")}
        <textarea required={variant.comment_mode === "required"} maxLength={1000} value={comment}
          disabled={busy} onChange={e => setComment(e.target.value)} />
      </label>}
      <div className="actions">
        <Button variant="outline" type="button" disabled={busy} onClick={onBack}>{say("Назад", "Артқа")}</Button>
        <Button type="submit" disabled={busy || !context || !fieldsReady}>{say("Сохранить черновик", "Нобайды сақтау")}</Button>
      </div>
    </form>
  </main>;
}
