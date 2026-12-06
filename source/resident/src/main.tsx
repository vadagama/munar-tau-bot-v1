import { Button, Card, CardContent, Alert, AlertDescription } from "@munar/ui";
import "@munar/ui/theme.css";
import { createRoot } from "react-dom/client";
import { useEffect, useState, type FormEvent } from "react";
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
import "./styles.css";

type Lang = "ru" | "kk";
interface Page { items: Item[]; next_cursor: string | null }

function Requests({ lang }: { lang: Lang }) {
  const kk = lang === "kk";
  const [page, setPage] = useState<Page | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [form, setForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  usePageRefresh(() => setRefresh(value => value + 1), !form && !busy && (page?.items.length ?? 0) < 100);
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  useEffect(() => {
    let current = true;
    setError("");
    apiFetch<Page>("/v1/resident/requests").then(value => {
      if (current) setPage(value);
    }).catch((e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [refresh]);
  async function more() {
    if (!page?.next_cursor) return;
    setBusy(true);
    try {
      const next = await apiFetch<Page>("/v1/resident/requests", { query: { cursor: page.next_cursor } });
      setPage({ items: [...page.items, ...next.items], next_cursor: next.next_cursor });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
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
      setForm(false); setRefresh(value => value + 1);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <main>
    <h1>{form ? (kk ? "Жаңа өтініш" : "Новое обращение") : (kk ? "Менің өтініштерім" : "Мои обращения")}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error} {!form && <Button variant="outline" onClick={() => setRefresh(v => v + 1)}>{kk ? "Қайталау" : "Повторить"}</Button>}</AlertDescription></Alert>}
    {sent && <p role="status">{sent}</p>}
    {form ? <ResidentRequestForm kk={kk} busy={busy} location={location} description={description}
      setLocation={setLocation} setDescription={setDescription} onSubmit={submit}
      onChange={() => setKey(crypto.randomUUID())} onCancel={() => setForm(false)} /> : <>
      <Button onClick={() => { setForm(true); setError(""); setSent(""); }}>{kk ? "Жаңа өтініш" : "Новое обращение"}</Button>
      {!page && !error && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
      {page?.items.length === 0 && <p>{kk ? "Өтініштер әзірге жоқ." : "У вас пока нет обращений."}</p>}
      <ul>{page?.items.map(item => <li key={item.id}><ResidentRequestCard item={item} kk={kk} /></li>)}</ul>
      {page?.next_cursor && <Button variant="outline" disabled={busy} onClick={() => void more()}>{kk ? "Тағы көрсету" : "Показать ещё"}</Button>}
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
    {session ? <ResidentRegistration key={session.user.id} lang={lang} initialInvite={Boolean(pendingInvite())} onAccessChange={setHasProfile} requests={<Requests lang={lang} />}
      onDeleted={async () => { setRemoved(true); await client?.auth.signOut({ scope: "local" }); }} /> : session === undefined ? <main aria-busy="true">…</main> :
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
