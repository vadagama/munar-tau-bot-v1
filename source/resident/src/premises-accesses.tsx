import { ResidentBack, ResidentHeading, ResidentSelect } from "./presentation";
import { Alert, AlertDescription, Button, Card, CardContent, Input, Label, Textarea } from "@munar/ui";
import { Copy, Link2, MailPlus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { apiFetch } from "./api";
import { label, roleLabels, sortAddressRows } from "../../core/src/locales/registry";
import { address, path, type Lang, type Premises } from "./premises-model";

interface Invitation { id: string; link: string; expires_at: string }
interface Connection extends Premises { full_name: string; can_revoke: boolean; can_dispute: boolean }
interface Review extends Premises { full_name: string; version: number; can_review: boolean; can_dispute: boolean }
interface Candidate { id: string; full_name: string }
interface Accesses { rooms: Premises[]; connections: Connection[]; invitations: Invitation[]; candidates: Candidate[]; reviews: Review[] }
type Action = { kind: "bind" } | { kind: "dispute"; link: Connection } | { kind: "revoke"; link: Connection } | { kind: "decision"; review: Review; decision: "approve" | "reject" | "dispute" };

export function PremisesAccesses({ lang, reviewId, mode, onClose, openMode, openReview, acceptInvitation }: {
  lang: Lang; reviewId?: string; mode?: "invite" | "bind"; onClose: () => void; openMode: (mode: string) => void; openReview: (id: string) => void; acceptInvitation?: ReactNode;
}) {
  const kk = lang === "kk";
  const [data, setData] = useState<Accesses | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [action, setAction] = useState<Action | null>(() => mode === "bind" ? { kind: "bind" } : null);
  const [candidate, setCandidate] = useState("");
  const [room, setRoom] = useState("");
  const [role, setRole] = useState("tenant");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const key = useRef(crypto.randomUUID());
  const formHeading = useRef<HTMLHeadingElement>(null);
  const generic = kk ? "Әрекет орындалмады. Күйді жаңартып, қайта көріңіз." : "Не удалось выполнить действие. Обновите данные и попробуйте снова.";
  const reviewPath = `${path}/reviews/${reviewId ?? ""}`;

  async function load(isCurrent = () => true) {
    try {
      if (reviewId) {
        const result = await apiFetch<Review>(reviewPath);
        if (isCurrent()) setReview(result);
      } else {
        const result = await apiFetch<Accesses>(path + "/accesses");
        if (isCurrent()) setData({ ...result, rooms: sortAddressRows(result.rooms, "code", "kind", "number") });
      }
      if (isCurrent()) setError("");
    } catch {
      if (isCurrent()) { setReview(null); setData(null); setError(generic); }
    }
  }

  useEffect(() => {
    let current = true;
    void load(() => current);
    return () => { current = false; };
  }, []);
  useEffect(() => { if (action) formHeading.current?.focus(); }, [action]);
  const chosen = data?.rooms.find(item => item.premises_id === room);

  function begin(next: Action) {
    setReason(""); setNotice(""); setError("");
    if (next.kind === "bind") { setRoom(""); setCandidate(""); setRole("tenant"); }
    key.current = crypto.randomUUID();
    setAction(next);
  }

  async function post(endpoint: string, body: object, idempotencyKey: string) {
    setBusy(true); setNotice(""); setError("");
    try {
      await apiFetch(path + endpoint, { method: "POST", body, idempotencyKey });
      if (reviewId || mode === "bind") onClose();
      else {
        setAction(null);
        await load();
        setNotice(kk ? "Орындалды." : "Готово.");
      }
    } catch { setError(generic); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action?.kind === "bind") {
      void post(`/${room}/bindings`, { person_id: candidate, role }, key.current);
    } else if (action?.kind === "revoke") {
      void post(`/${action.link.premises_id}/accesses/${action.link.id}/revoke`, { reason }, key.current);
    } else if (action?.kind === "dispute") {
      void post(`/accesses/${action.link.id}/dispute`, { reason }, key.current);
    } else if (action?.kind === "decision") {
      void post(`/reviews/${action.review.id}/decision`, {
        decision: action.decision, reason, expected_version: action.review.version,
      }, key.current);
    }
  }

  const requiresReason = (action?.kind === "revoke" || action?.kind === "dispute") || (action?.kind === "decision" && action.decision !== "approve");
  const date = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty" });
  const inviteKey = useRef(crypto.randomUUID());
  const revokeKeys = useRef(new Map<string, string>());
  const [copied, setCopied] = useState("");
  async function copy(invitation: Invitation) {
    try {
      await navigator.clipboard.writeText(invitation.link);
      setCopied(invitation.id);
    } catch {
      document.getElementById(`invite-link-${invitation.id}`)?.focus();
    }
  }

  const [createdInvite, setCreatedInvite] = useState<Invitation>();
  async function createInvite() {
    setBusy(true); setError("");
    try {
      const result = await apiFetch<Invitation>(path + "/invites", { method: "POST", body: {}, idempotencyKey: inviteKey.current });
      setCreatedInvite(result);
      inviteKey.current = crypto.randomUUID();
    } catch { setError(generic); }
    finally { setBusy(false); }
  }

  return <main>
    <ResidentBack lang={lang} onClick={onClose} disabled={busy} />
    <ResidentHeading title={mode === "invite" ? (kk ? "Тұрғынды шақыру" : "Пригласить жильца")
        : mode === "bind" ? (kk ? "Тұрғынды үй-жайға байланыстыру" : "Привязать жильца к помещению")
        : reviewId ? (kk ? "Үй-жай сауалнамасы" : "Анкета помещения")
        : (kk ? "Қолжетімділік және шақырулар" : "Доступы и приглашения")} />
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {notice && <p role="status">{notice}</p>}
    {!data && !review && !error && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
    {!action && review && <Card><CardContent className="registration-panel">
      <strong>{review.full_name}</strong><span>{address(review, lang)} · {label(roleLabels, review.role, lang)}</span>
      <div className="actions">
        {review.can_review && <>
          <Button onClick={() => begin({ kind: "decision", review, decision: "approve" })}>{kk ? "Растау" : "Подтвердить"}</Button>
          <Button variant="outline" onClick={() => begin({ kind: "decision", review, decision: "reject" })}>{kk ? "Бас тарту" : "Отклонить"}</Button>
        </>}
        {review.can_dispute && <Button variant="outline" onClick={() => begin({ kind: "decision", review, decision: "dispute" })}>
          {kk ? "Дау туралы хабарлау" : "Сообщить о споре"}
        </Button>}
      </div>
    </CardContent></Card>}
    {error && !data && !review && <Button variant="outline" disabled={busy} onClick={() => void load()}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {mode === "invite" && data && <Card><CardContent className="resident-detail-content">
      <h2>{kk ? "Шақыру сілтемесі" : "Ссылка-приглашение"}</h2>
      <p>{kk ? "Шақыру қабылданғаннан кейін үй-жай мен тұрғынның рөлін таңдаңыз."
        : "После принятия приглашения выберите помещение и роль жильца."}</p>
      {createdInvite ? <>
        <Label htmlFor={`invite-link-${createdInvite.id}`}>{kk ? "Сілтеме" : "Ссылка"}</Label>
        <Input id={`invite-link-${createdInvite.id}`} value={createdInvite.link} readOnly onFocus={event => event.target.select()} />
        <div className="actions">
          <Button onClick={() => void copy(createdInvite)}><Copy size={17} aria-hidden="true" />{kk ? "Көшіру" : "Копировать"}</Button>
          {createdInvite.link.startsWith("https://t.me/") && <Button asChild variant="outline">
            <a href={createdInvite.link} target="_blank" rel="noopener noreferrer">{kk ? "Шақыруды ашу" : "Открыть приглашение"}</a>
          </Button>}
        </div>
        {copied === createdInvite.id && <span role="status">{kk ? "Көшірілді." : "Скопировано."}</span>}
      </> : <Button disabled={busy || !data.rooms.length} onClick={() => void createInvite()}>{kk ? "Шақыру жасау" : "Создать приглашение"}</Button>}
    </CardContent></Card>}
    {!mode && !action && data && <section className="resident-accesses" aria-labelledby="premises-accesses">
      <h2 id="premises-accesses">{kk ? "Тұрғындардың қолжетімділігі" : "Доступы жильцов"}</h2>
      {data.candidates.length > 0 && <div className="actions resident-accesses-actions">
        <Button onClick={() => openMode("bind")}>
          <Link2 size={17} aria-hidden="true" />{kk ? "Үй-жайға байланыстыру" : "Привязать к помещению"}
        </Button>
      </div>}
      {!data.rooms.length && <p>{kk ? "Сізде меншік иесі ретінде расталған үй-жай жоқ." : "У вас нет помещения с подтверждённой ролью собственника."}</p>}
      {data.rooms.length > 0 && (data.connections.length || data.reviews.length ?
        <Card><CardContent><ul className="resident-access-list">
          {data.connections.map(link => <li key={link.id}>
            <div><strong>{link.full_name}</strong><p>{address(link, lang)} · {label(roleLabels, link.role, lang)}</p></div>
            <div className="actions">
              {link.can_revoke && <Button disabled={busy} variant="outline" onClick={() => begin({ kind: "revoke", link })}>
                {kk ? "Кері қайтару" : "Отозвать"}</Button>}
              {link.can_dispute && <Button disabled={busy} variant="outline" onClick={() => begin({ kind: "dispute", link })}>
                {kk ? "Қолжетімділік туралы дау" : "Оспорить доступ"}</Button>}
            </div>
          </li>)}
          {data.reviews.map(row => <li key={row.id}>
            <div><strong>{row.full_name}</strong><p>{address(row, lang)} · {label(roleLabels, row.role, lang)}</p></div>
            <Button disabled={busy} variant="outline" onClick={() => openReview(row.id)}>{kk ? "Сауалнаманы ашу" : "Открыть анкету"}</Button>
          </li>)}
        </ul></CardContent></Card>
        : <p>{kk ? "Белсенді қолжетімділіктер мен сауалнамалар жоқ." : "Действующих доступов и анкет на проверке нет."}</p>)}
    </section>}
    {action && (action.kind !== "bind" || data) && <Card><CardContent><form className="registration-panel" onSubmit={submit} aria-busy={busy}>
      {action.kind !== "bind" && <h2 tabIndex={-1} ref={formHeading}>{action.kind === "revoke" ? (kk ? "Қолжетімділікті тоқтату" : "Отозвать доступ")
        : (kk ? "Шешімді растау" : "Подтвердить решение")}</h2>}
      <fieldset className="registration-panel" disabled={busy}>
        {action.kind === "bind" && <>
          <div><Label htmlFor="binding-candidate">{kk ? "Шақырылған тұрғын" : "Приглашённый жилец"}</Label>
            <ResidentSelect id="binding-candidate" aria-describedby="binding-candidate-hint" required value={candidate} onChange={e => { setCandidate(e.target.value); key.current = crypto.randomUUID(); }}>
              <option value="">{kk ? "Таңдаңыз" : "Выберите"}</option>
              {data?.candidates.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
            </ResidentSelect>
            <p id="binding-candidate-hint" className="pt-1.5 text-sm text-muted-foreground">
              {kk ? "Мұнда тек сіздің шақыруыңызды қабылдаған тұрғындар көрсетіледі."
                : "Здесь отображаются только жильцы, принявшие ваше приглашение."}
            </p>
          </div>
          <div><Label htmlFor="binding-room">{kk ? "Үй-жай" : "Помещение"}</Label>
            <ResidentSelect id="binding-room" required value={room} onChange={e => { setRoom(e.target.value); setRole("tenant"); key.current = crypto.randomUUID(); }}>
              <option value="">{kk ? "Таңдаңыз" : "Выберите"}</option>
              {data?.rooms.map(item => <option key={item.premises_id} value={item.premises_id}>{address(item, lang)}</option>)}
            </ResidentSelect></div>
          <div><Label htmlFor="binding-role">{kk ? "Рөл" : "Роль"}</Label>
            <ResidentSelect id="binding-role" value={role} onChange={e => { setRole(e.target.value); key.current = crypto.randomUUID(); }}>
              {(chosen?.kind === "apartment" ? ["tenant", "resident", "other"] : ["tenant", "other"]).map(value =>
                <option key={value} value={value}>{label(roleLabels, value, lang)}</option>)}
            </ResidentSelect></div>
        </>}
        {action.kind === "revoke" && <p>{action.link.full_name} · {address(action.link, lang)}. {kk
          ? "Осы үй-жайға қолжетімділік тоқтайды. Тұрғынға хабарлама жіберіледі."
          : "Доступ к этому помещению прекратится. Жилец получит уведомление."}</p>}
        {action.kind === "dispute" && <p>{action.link.full_name} · {address(action.link, lang)}. {kk
          ? "Дау ОСИ-ге жіберіледі. Қолжетімділік әзірге сақталады."
          : "Спор передадут в ОСИ. Доступ пока сохранится."}</p>}
        {action.kind === "decision" && <p>{action.review.full_name} · {address(action.review, lang)}. {action.decision === "dispute"
          ? (kk ? "Дау ОСИ-ге жіберіледі. Қолжетімділік әзірге сақталады." : "Спор передадут в ОСИ. Доступ пока сохранится.")
          : action.decision === "approve" ? (kk ? "Сауалнама расталады." : "Анкета будет подтверждена.")
          : (kk ? "Сауалнама қабылданбайды." : "Анкета будет отклонена.")}</p>}
        {requiresReason && <div><Label htmlFor="access-reason">{kk ? "Себебі" : "Причина"}</Label>
          <Textarea id="access-reason" required maxLength={300} value={reason}
            onChange={e => { setReason(e.target.value); key.current = crypto.randomUUID(); }} /></div>}
      </fieldset>
      <div className="actions">
        <Button type="submit" disabled={busy || (requiresReason && !reason.trim()) || (action.kind === "bind" && (!room || !candidate))}>{action.kind === "bind" ? (kk ? "Тұрғынды байланыстыру" : "Привязать жильца") : (kk ? "Растау" : "Подтвердить")}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => mode === "bind" ? onClose() : setAction(null)}>{kk ? "Бас тарту" : "Отмена"}</Button>
      </div>
    </form></CardContent></Card>}
    {!mode && !reviewId && (acceptInvitation || data?.invitations.length || data?.rooms.length) ? (
      <section className="resident-accesses" aria-labelledby="premises-invitations">
        <h2 id="premises-invitations">{kk ? "Шақырулар" : "Приглашения"}</h2>
        <div className="actions resident-accesses-actions">
          {!!data?.rooms.length && <Button disabled={busy} onClick={() => openMode("invite")}>
            <MailPlus size={17} aria-hidden="true" />{kk ? "Тұрғынды шақыру" : "Пригласить жильца"}
          </Button>}
          {acceptInvitation}
        </div>
        {!!data?.invitations.length && <div className="resident-accesses"><h3 className="m-0 text-sm font-semibold">{kk ? "Белсенді шақырулар" : "Действующие приглашения"}</h3>
          <ul>{data.invitations.map(item => <li key={item.id}><Card><CardContent className="registration-panel">
            <Label htmlFor={`invite-link-${item.id}`}>{kk ? "Шақыру сілтемесі" : "Ссылка-приглашение"}</Label>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <Input id={`invite-link-${item.id}`} value={item.link} readOnly onFocus={e => e.target.select()} />
              <Button variant="outline" size="icon-lg" className="size-11" disabled={busy}
                aria-label={kk ? "Сілтемені көшіру" : "Скопировать ссылку"}
                title={kk ? "Сілтемені көшіру" : "Скопировать ссылку"} onClick={() => void copy(item)}>
                <Copy size={17} aria-hidden="true" />
              </Button>
            </div>
            <div>{kk ? "Жарамдылық мерзімі" : "Действует до"} <time dateTime={item.expires_at}>{date.format(new Date(item.expires_at))}</time></div>
            <div className="actions">
              <Button variant="outline" disabled={busy} onClick={() => {
                const savedKey = revokeKeys.current.get(item.id) ?? crypto.randomUUID();
                revokeKeys.current.set(item.id, savedKey);
                void post(`/invites/${item.id}/revoke`, {}, savedKey);
              }}>{kk ? "Шақыруды кері қайтару" : "Отозвать приглашение"}</Button>
            </div>
            {copied === item.id && <span role="status">{kk ? "Көшірілді." : "Скопировано."}</span>}
          </CardContent></Card></li>)}</ul></div>}
      </section>
    ) : null}
  </main>;
}
