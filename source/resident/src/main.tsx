import { createRoot } from "react-dom/client";
import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { BrandLogo } from "../../admin/src/components/brand-logo";
import { getSupabase } from "../../admin/src/lib/supabase";
import { signInWithTelegram } from "../../admin/src/lib/telegram-auth";
import { logout } from "../../admin/src/lib/logout";
import { getAuthCallbackError, hadPkceCodeAtLoad } from "../../admin/src/lib/auth-callback";
import { apiFetch } from "../../admin/src/lib/api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { requestStateText } from "../../core/src/locales/requests";
import "./styles.css";

type Lang = "ru" | "kk";
interface Item { id: string; number: string | null; state: string; description: string; created_at: string }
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
    {error && <p role="alert">{error} {!form && <button onClick={() => setRefresh(v => v + 1)}>{kk ? "Қайталау" : "Повторить"}</button>}</p>}
    {sent && <p role="status">{sent}</p>}
    {form ? <form onSubmit={submit} onChange={() => setKey(crypto.randomUUID())}>
      <label>{kk ? "Мекенжай немесе орын" : "Адрес или место"}<input required value={location} onChange={e => setLocation(e.target.value)} /></label>
      <label>{kk ? "Не болды?" : "Что произошло?"}<textarea required rows={5} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <div className="actions"><button className="primary" disabled={busy || !location.trim() || !description.trim()}>{kk ? "Жіберу" : "Отправить"}</button>
      <button type="button" disabled={busy} onClick={() => setForm(false)}>{kk ? "Артқа" : "Назад"}</button></div>
    </form> : <>
      <button className="primary" onClick={() => { setForm(true); setError(""); setSent(""); }}>{kk ? "Жаңа өтініш" : "Новое обращение"}</button>
      {!page && !error && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
      {page?.items.length === 0 && <p>{kk ? "Өтініштер әзірге жоқ." : "У вас пока нет обращений."}</p>}
      <ul>{page?.items.map(item => <li key={item.id}><strong>{item.number ?? (kk ? "Жоба" : "Черновик")}</strong>
        <span>{requestStateText(item.state, lang)}</span><p>{item.description}</p>
        <time dateTime={item.created_at}>{new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", { timeZone: "Asia/Almaty" }).format(new Date(item.created_at))}</time></li>)}</ul>
      {page?.next_cursor && <button disabled={busy} onClick={() => void more()}>{kk ? "Тағы көрсету" : "Показать ещё"}</button>}
    </>}
  </main>;
}

function App() {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem("resident-lang") === "kk" ? "kk" : "ru");
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState(() => getAuthCallbackError() ? "Telegram: вход отменён / кіру тоқтатылды" : "");
  const kk = lang === "kk";
  const client = getSupabase();
  useEffect(() => {
    if (!client) { setSession(null); return; }
    const { data } = client.auth.onAuthStateChange((event, value) => {
      setSession(value);
      if (event === "INITIAL_SESSION" && !value && hadPkceCodeAtLoad()) setError("Сеанс не создан. Войдите ещё раз. / Қайта кіріңіз.");
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem("resident-lang", lang); }, [lang]);
  return <><header><BrandLogo caption={kk ? "Тұрғын кабинеті" : "Кабинет жителя"} />
    <div className="actions"><button onClick={() => setLang(kk ? "ru" : "kk")}>{kk ? "Русский" : "Қазақша"}</button>
    {session && <button onClick={() => void logout()}>{kk ? "Шығу" : "Выйти"}</button>}</div></header>
    {session ? <Requests key={session.user.id} lang={lang} /> : session === undefined ? <main aria-busy="true">…</main> :
    <main className="login"><section><h1>{kk ? "Тұрғын кабинеті" : "Кабинет жителя"}</h1>
      <p>{kk ? "ОСИ-ге өтініш жіберіп, оның орындалуын қадағалаңыз." : "Направьте обращение в ОСИ и следите за его выполнением."}</p>
      <button className="primary" disabled={!client} onClick={async () => {
        if (client) { const result = await signInWithTelegram(client); setError(result.error ?? ""); }
      }}>{kk ? "Telegram арқылы кіру" : "Войти через Telegram"}</button>
      {!client && <p role="status">{kk ? "Кіру бапталмаған." : "Вход в этой среде ещё не настроен."}</p>}
      {error && <p role="alert">{error}</p>}</section></main>}</>;
}

createRoot(document.getElementById("root")!).render(<App />);
