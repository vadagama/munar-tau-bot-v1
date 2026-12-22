import { mergeRowBatch, readRowWindow } from "../../admin/src/lib/row-window";
import { ScrollBoundary, Button, Card, CardContent, Alert, AlertDescription, LoadingPlaceholder } from "@munar/ui";
import "@munar/ui/theme.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { BrandLogo } from "../../admin/src/components/brand-logo";
import { getSupabase } from "../../admin/src/lib/supabase";
import { signInWithTelegram } from "../../admin/src/lib/telegram-auth";
import { logout } from "../../admin/src/lib/logout";
import { getAuthCallbackError, hadPkceCodeAtLoad } from "../../admin/src/lib/auth-callback";
import { apiFetch, closeTelegramApp, endTelegramSession, inTelegram, startTelegramSession, telegramSessionEnded } from "./api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { ResidentRequestCard, ResidentRequestForm, type ResidentRequest as Item } from "./request-view";
import { ResidentApplications } from "./access-applications";
import { ResidentAlertCard, ResidentAlerts } from "./alerts";
import { ResidentPollCard, ResidentPolls } from "./polls";
import { LinkedRequest } from "./linked-request";
import { residentProfileStartParam } from "../../core/src/domains/notifications/mini-app";
import { ResidentProfile } from "./profile";
import { parseResidentTarget, rememberResidentTarget, residentTargetStorageKey, type ResidentSection } from "./record-target";
import "./styles.css";

type Lang = "ru" | "kk";
type Section = ResidentSection | "profile";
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

export function ResidentApp() {
  const [target, setTarget] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("target");
    if (value !== null) return parseResidentTarget(value);
    return hadPkceCodeAtLoad() || getAuthCallbackError()
      ? parseResidentTarget(sessionStorage.getItem(residentTargetStorageKey)) : null;
  });
  const [section, setSection] = useState<Section>(target?.section ?? "requests");
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem("resident-lang") === "kk" ? "kk" : "ru");
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [miniSession, setMiniSession] = useState<Awaited<ReturnType<typeof startTelegramSession>> | null | undefined>(undefined);
  const [retryMiniSession, setRetryMiniSession] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState(() => getAuthCallbackError() ? "Telegram: вход отменён / кіру тоқтатылды" : "");
  const kk = lang === "kk";
  const client = inTelegram ? null : getSupabase();
  useEffect(() => {
    if (inTelegram) return;
    if (!client) { setSession(null); return; }
    const { data } = client.auth.onAuthStateChange((event, value) => {
      setSession(value);
      if (event === "INITIAL_SESSION" && !value && hadPkceCodeAtLoad()) setError("Сеанс не создан. Войдите ещё раз. / Қайта кіріңіз.");
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  useEffect(() => {
    if (!inTelegram) return;
    let current = true;
    const expired = () => {
      setMiniSession(null);
      setError("Откройте кабинет заново в Telegram. / Кабинетті Telegram-да қайта ашыңыз.");
    };
    window.addEventListener(telegramSessionEnded, expired);
    void startTelegramSession().then(result => {
      if (!current) return;
      const initial = parseResidentTarget(result.start_param);
      setTarget(initial);
      setSection(result.start_param === residentProfileStartParam ? "profile" : initial?.section ?? "requests");
      if (result.language) setLang(result.language);
      setMiniSession(result);
    }).catch(() => {
      if (!current) return;
      expired();
    });
    return () => {
      current = false;
      window.removeEventListener(telegramSessionEnded, expired);
    };
  }, [retryMiniSession]);
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem("resident-lang", lang); }, [lang]);
  useEffect(() => {
    if (!session) return;
    rememberResidentTarget(null);
    const url = new URL(window.location.href);
    if (target) url.searchParams.set("target", `${target.kind}_${target.id}`);
    else url.searchParams.delete("target");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [session, target]);
  function navigate(next: Section) {
    setTarget(null);
    setSection(next);
  }
  async function leaveMiniApp() {
    if (leaving) return;
    setLeaving(true);
    try {
      await endTelegramSession();
      setMiniSession(null);
      closeTelegramApp();
    } catch {
      setError("Не удалось завершить сеанс. / Сеансты аяқтау мүмкін болмады.");
    } finally {
      setLeaving(false);
    }
  }
  const profileKey = inTelegram ? miniSession?.profile_id : session?.user.id;
  const loadingSession = inTelegram ? miniSession === undefined : session === undefined;
  return <div className="resident-ui"><header><BrandLogo caption={kk ? "Тұрғын кабинеті" : "Кабинет жителя"} />
    <div className="actions"><Button variant="outline" onClick={() => setLang(kk ? "ru" : "kk")}>{kk ? "Русский" : "Қазақша"}</Button>
    {profileKey && <Button variant="outline" disabled={leaving} onClick={() => void (inTelegram ? leaveMiniApp() : logout())}>{kk ? "Шығу" : "Выйти"}</Button>}</div></header>
    {profileKey ? <>
      {inTelegram && error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <nav className="resident-sections actions" aria-label={kk ? "Бөлімдер" : "Разделы"}>
        <Button variant={section === "applications" ? "default" : "outline"} aria-pressed={section === "applications"}
          onClick={() => navigate("applications")}>{kk ? "Кіру өтінімдері" : "Заявки"}</Button>
        <Button variant={section === "requests" ? "default" : "outline"} aria-pressed={section === "requests"}
          onClick={() => navigate("requests")}>{kk ? "Өтініштер" : "Обращения"}</Button>
        <Button variant={section === "alerts" ? "default" : "outline"} aria-pressed={section === "alerts"}
          onClick={() => navigate("alerts")}>{kk ? "Ескертулер" : "Оповещения"}</Button>
        <Button variant={section === "polls" ? "default" : "outline"} aria-pressed={section === "polls"}
          onClick={() => navigate("polls")}>{kk ? "Сауалнамалар" : "Опросы"}</Button>
        {inTelegram && <Button variant={section === "profile" ? "default" : "outline"} aria-pressed={section === "profile"}
          onClick={() => navigate("profile")}>Профиль</Button>}
      </nav>
      {section === "profile" && <ResidentProfile key={profileKey} lang={lang} />}
      {section === "requests" && (target?.kind === "request"
        ? <LinkedRequest key={`${profileKey}:${target.id}`} id={target.id} lang={lang} onBack={() => navigate("requests")} />
        : <Requests key={profileKey} lang={lang} />)}
      {section === "applications" && <ResidentApplications key={`${profileKey}:${target?.id ?? "list"}`} lang={lang}
        initialId={target?.kind === "application" ? target.id : undefined} onLeaveInitial={() => navigate("applications")} />}
      {section === "alerts" && (target?.kind === "incident" || target?.kind === "outage"
        ? <ResidentAlertCard key={`${profileKey}:${target.id}`} target={{ kind: target.kind, id: target.id }} lang={lang} onBack={() => navigate("alerts")} />
        : <ResidentAlerts key={profileKey} lang={lang} />)}
      {section === "polls" && (target?.kind === "poll"
        ? <ResidentPollCard key={`${profileKey}:${target.id}`} id={target.id} lang={lang} onBack={() => navigate("polls")} />
        : <ResidentPolls key={profileKey} lang={lang} />)}
    </> : loadingSession ? <main>
      <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка профиля"} />
    </main> : inTelegram ? <main>
      {miniSession?.profile_state === "registration_required" ? <>
        <h1>{kk ? "Тіркелу қажет" : "Нужна регистрация"}</h1>
        <p>{kk ? "Өтінімді тұрғын ботында толтырыңыз." : "Заполните анкету в боте жителя."}</p>
        <Button disabled={leaving} onClick={() => void leaveMiniApp()}>{kk ? "Ботқа оралу" : "Вернуться в бот"}</Button>
      </> : <>
        <h1>{kk ? "Кабинет жүктелмеді" : "Не удалось открыть кабинет"}</h1>
        <Button onClick={() => { setError(""); setMiniSession(undefined); setRetryMiniSession(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>
        <Button variant="outline" onClick={closeTelegramApp}>{kk ? "Ботқа оралу" : "Вернуться в бот"}</Button>
      </>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    </main> :
    <main className="login"><Card><CardContent><h1>{kk ? "Тұрғын кабинеті" : "Кабинет жителя"}</h1>
      <p>{kk ? "ОСИ-ге өтініш жіберіп, оның орындалуын қадағалаңыз." : "Направьте обращение в ОСИ и следите за его выполнением."}</p>
      <Button disabled={!client} onClick={async () => {
        if (client) {
          rememberResidentTarget(target);
          const result = await signInWithTelegram(client);
          setError(result.error ?? "");
        }
      }}>{kk ? "Telegram арқылы кіру" : "Войти через Telegram"}</Button>
      {!client && <p role="status">{kk ? "Кіру бапталмаған." : "Вход в этой среде ещё не настроен."}</p>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}</CardContent></Card></main>}</div>;
}
