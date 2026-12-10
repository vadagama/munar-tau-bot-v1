import { mergeRowBatch, readRowWindow } from "../../admin/src/lib/row-window";
import { ScrollBoundary, Button, Card, CardContent, Alert, AlertDescription, LoadingPlaceholder } from "@munar/ui";
import "@munar/ui/theme.css";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { BrandLogo } from "../../admin/src/components/brand-logo";
import { getSupabase } from "../../admin/src/lib/supabase";
import { logout } from "../../admin/src/lib/logout";
import { signInWithTelegram } from "../../admin/src/lib/telegram-auth";
import { getAuthCallbackError, hadPkceCodeAtLoad } from "../../admin/src/lib/auth-callback";
import { apiFetch } from "../../admin/src/lib/api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { ResidentRequestCard, ResidentRequestForm, type ResidentRequest as Item } from "./request-view";
import { PremisesInvite, pendingInvite } from "./premises-invite";
import { ResidentRegistration } from "./registration";
import { ResidentApplications } from "./access-applications";
import "./styles.css";

type Lang = "ru" | "kk";
interface Page { items: Item[]; next_cursor: string | null }

function Requests({ lang }: { lang: Lang }) {
  const kk = lang === "kk";
  const [page, setPage] = useState<Page | null>(null);
  const generation = useRef(0);
  const retryCursor = useRef("");
  const [form, setForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  async function load(cursor = "", count = 1) {
    const request = ++generation.current;
    retryCursor.current = cursor;
    setBusy(true);
    setError("");
    try {
      const result = await readRowWindow(cursor, count,
        start => start ? apiFetch<Page>("/v1/resident/requests", { query: { cursor: start } }) : apiFetch<Page>("/v1/resident/requests"),
        page => page.items, page => page.next_cursor, () => generation.current === request);
      if (generation.current === request) {
        setPage(previous => ({ items: mergeRowBatch(cursor ? previous?.items ?? [] : [], result.rows), next_cursor: result.next }));
      }
    } catch (e) {
      if (generation.current === request) setError((e as Error).message);
    } finally {
      if (generation.current === request) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    return () => { generation.current++; };
  }, []);
  usePageRefresh(() => load("", page?.items.length), !form && !busy);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch<Item>("/v1/requests", {
        method: "POST", idempotencyKey: key, body: { text: description.trim(), location_text: location.trim(), kind: "request", source: "web" },
      });
      setSent((kk ? "Өтініш тіркелді " : "Обращение зарегистрировано ") + (result.number ?? ""));
      setDescription(""); setLocation(""); setKey(crypto.randomUUID());
      setForm(false); await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main>
    <h1>{form ? (kk ? "Жаңа өтініш" : "Новое обращение") : (kk ? "Менің өтініштерім" : "Мои обращения")}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error} {!form && <Button variant="outline" onClick={() => void load(retryCursor.current, retryCursor.current ? 1 : page?.items.length)}>{kk ? "Қайталау" : "Повторить"}</Button>}</AlertDescription></Alert>}
    {sent && <p role="status">{sent}</p>}
    {form ? <ResidentRequestForm kk={kk} busy={busy} location={location} description={description}
      setLocation={setLocation} setDescription={setDescription} onSubmit={submit}
      onChange={() => setKey(crypto.randomUUID())} onCancel={() => setForm(false)} /> : <>
      <Button onClick={() => { setForm(true); setError(""); setSent(""); }}>{kk ? "Жаңа өтініш" : "Новое обращение"}</Button>
      {!page && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обращений"} />}
      {page?.items.length === 0 && <p>{kk ? "Өтініштер әзірге жоқ." : "У вас пока нет обращений."}</p>}
      <ul>{page?.items.map(item => <li key={item.id}><ResidentRequestCard item={item} kk={kk} /></li>)}</ul>
      {busy && page && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Обновление обращений"} compact />}
      {page?.next_cursor && !busy && !error && <ScrollBoundary key={page.next_cursor} onReach={() => void load(page.next_cursor!)} />}
    </>}
  </main>;
}

function App() {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem("resident-lang") === "kk" ? "kk" : "ru");
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState(() => getAuthCallbackError() ? "Telegram: вход отменён / кіру тоқтатылды" : "");
  const [invite, setInvite] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  const kk = lang === "kk";
  const client = getSupabase();
  useEffect(() => {
    if (!client) { setSession(null); return; }
    const { data } = client.auth.onAuthStateChange((event, value) => {
      setSession(value);
      if (!value) setHasProfile(false);
      if (event === "INITIAL_SESSION" && !value && hadPkceCodeAtLoad()) setError("Сеанс не создан. Войдите ещё раз. / Қайта кіріңіз.");
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem("resident-lang", lang); }, [lang]);
  async function login() {
    if (!client) return;
    setRemoved(false);
    const result = await signInWithTelegram(client);
    setError(result.error ?? "");
  }
  return <div className="resident-ui"><header><BrandLogo caption={kk ? "Тұрғын кабинеті" : "Кабинет жителя"} />
    <div className="actions"><Button variant="outline" onClick={() => setLang(kk ? "ru" : "kk")}>{kk ? "Русский" : "Қазақша"}</Button>
    {session && <Button variant="outline" onClick={() => void (hasProfile ? logout() : client?.auth.signOut({ scope: "local" }))}>{kk ? "Шығу" : "Выйти"}</Button>}</div></header>
    {session ? <ResidentRegistration key={session.user.id} lang={lang} initialInvite={Boolean(pendingInvite())} onAccessChange={setHasProfile} requests={<Requests lang={lang} />} applications={<ResidentApplications lang={lang} />}
      onDeleted={async () => { setRemoved(true); await client?.auth.signOut({ scope: "local" }); }} /> : session === undefined ? <main><LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка профиля"} /></main> :
    invite ? <><PremisesInvite lang={lang} onClose={() => setInvite(false)} onLogin={login} />
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}</> :
    <main className="login"><Card><CardContent><h1>{kk ? "Тұрғын кабинеті" : "Кабинет жителя"}</h1>
      <p>{kk ? "ОСИ-ге өтініш жіберіп, оның орындалуын қадағалаңыз." : "Направьте обращение в ОСИ и следите за его выполнением."}</p>
      <div className="actions">
        <Button disabled={!client} onClick={() => void login()}>{kk ? "Telegram арқылы кіру" : "Войти через Telegram"}</Button>
        <Button variant="outline" disabled={!client} onClick={() => { setError(""); setInvite(true); }}>
          {kk ? "Шақыруды қабылдау" : "Принять приглашение"}
        </Button>
      </div>
      {!client && <p role="status">{kk ? "Кіру бапталмаған." : "Вход в этой среде ещё не настроен."}</p>}
      {removed && <p role="status">{kk ? "Сауалнама кері қайтарылды." : "Анкета отозвана."}</p>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}</CardContent></Card></main>}</div>;
}

createRoot(document.getElementById("root")!).render(<App />);
