import { mergeRowBatch, readRowWindow } from "../../admin/src/lib/row-window";
import { ScrollBoundary, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Alert, AlertDescription, LoadingPlaceholder, Input } from "@munar/ui";
import "@munar/ui/theme.css";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { BrandLogo } from "../../admin/src/components/brand-logo";
import { getSupabase } from "../../admin/src/lib/supabase";
import { logout } from "../../admin/src/lib/logout";
import { signInWithTelegram } from "../../admin/src/lib/telegram-auth";
import { getAuthCallbackError, hadPkceCodeAtLoad } from "../../admin/src/lib/auth-callback";
import { apiFetch, endTelegramSession, linkedRoute, miniApp, startTelegramSession, telegram } from "./api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { Search, ListFilter } from "lucide-react";
import { requestKinds, residentRequestKind, ResidentRequestDetail, ResidentRequestCard, ResidentRequestForm, type ResidentRequest as Item } from "./request-view";
import { PremisesInvite, pendingInvite } from "./premises-invite";
import { ResidentRegistration } from "./registration";
import { ResidentIdentity } from "./shell";
import { ResidentApplications } from "./access-applications";
import "./styles.css";

type Lang = "ru" | "kk";
interface Page { items: Item[]; next_cursor: string | null }

function Requests({ lang, route }: { lang: Lang; route: string }) {
  const kk = lang === "kk";
  const [page, setPage] = useState<Page | null>(null);
  const generation = useRef(0);
  const retryCursor = useRef("");
  const form = route === "#requests/new";
  const detailId = route.match(/^#requests\/([a-f0-9-]{36})$/i)?.[1];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("request");
  const [archive, setArchive] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [filterKind, setFilterKind] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  async function load(cursor = "", count = 1) {
    const request = ++generation.current;
    retryCursor.current = cursor;
    setBusy(true);
    setError("");
    try {
      const result = await readRowWindow(cursor, count,
        start => apiFetch<Page>("/v1/resident/requests", { query: { cursor: start, archive: String(archive), search: query, kind: filterKind } }),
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
    if (!form && !detailId) { setPage(null); void load(); }
    return () => { generation.current++; };
  }, [archive, query, filterKind, form, detailId]);
  usePageRefresh(() => load("", page?.items.length), !form && !detailId && !busy);
  async function submit(draft: boolean) {
    if (busy || !description.trim() || !location.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch<Item>("/v1/requests", {
        method: "POST", idempotencyKey: `${key}:${draft ? "draft" : "submit"}`, body: { text: description.trim(), location_text: location.trim(), kind, source: "web", as_draft: draft },
      });
      if (!draft) setSent((kk ? "Өтініш тіркелді " : "Обращение зарегистрировано ") + (result.number ?? ""));
      setDescription(""); setLocation(""); setKey(crypto.randomUUID());
      setKind("request");
      window.location.hash = draft ? `#requests/${result.id}` : "#requests";
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (detailId) return <ResidentRequestDetail key={detailId} id={detailId} lang={lang} />;
  return <main>
    <h1>{form ? (kk ? "Жаңа өтініш" : "Новое обращение") : (kk ? "Менің өтініштерім" : "Мои обращения")}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{error} {!form && <Button variant="outline" onClick={() => void load(retryCursor.current, retryCursor.current ? 1 : page?.items.length)}>{kk ? "Қайталау" : "Повторить"}</Button>}</AlertDescription></Alert>}
    {sent && <p role="status">{sent}</p>}
    {form ? <ResidentRequestForm kk={kk} busy={busy} location={location} description={description}
      setLocation={setLocation} setDescription={setDescription} kind={kind} setKind={setKind}
      onDraft={() => void submit(true)} onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(false); }}
      onChange={() => setKey(crypto.randomUUID())} onCancel={() => { window.location.hash = "#requests"; }} /> : <>
      <Button onClick={() => { window.location.hash = "#requests/new"; setError(""); setSent(""); }}>{kk ? "Жаңа өтініш" : "Новое обращение"}</Button>
      <div className="actions">
        <Button variant={archive ? "outline" : "default"} onClick={() => setArchive(false)} aria-pressed={!archive}>{kk ? "Белсенді" : "Активные"}</Button>
        <Button variant={archive ? "default" : "outline"} onClick={() => setArchive(true)} aria-pressed={archive}>{kk ? "Мұрағат" : "Архив"}</Button>
      </div>
      <div className="resident-search">
        <label><Search size={18} aria-hidden="true" /><Input type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={150}
          placeholder={kk ? "Нөмір, мекенжай немесе атау" : "Номер, адрес или название"} aria-label={kk ? "Өтініштерді іздеу" : "Поиск обращений"} /></label>
        <Button variant="outline" size="icon" aria-label={kk ? "Сүзгілер" : "Фильтры"} aria-expanded={showFilters}
          aria-controls="request-filters" onClick={() => setShowFilters(!showFilters)}><ListFilter size={19} aria-hidden="true" /></Button>
      </div>
      {showFilters && <label id="request-filters" className="resident-filter">{kk ? "Өтініш түрі" : "Вид обращения"}
        <select value={filterKind} onChange={event => setFilterKind(event.target.value)}>
          <option value="">{kk ? "Барлық түрлер" : "Все виды"}</option>
          {Object.keys(requestKinds).map(value => <option key={value} value={value}>{residentRequestKind(value, kk)}</option>)}
        </select>
      </label>}
      {!page && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обращений"} />}
      {page?.items.length === 0 && <p>{query || filterKind ? (kk ? "Ештеңе табылмады." : "Ничего не найдено.") : (kk ? "Өтініштер әзірге жоқ." : "Обращений пока нет.")}</p>}
      <ul>{page?.items.map(item => <li key={item.id}><ResidentRequestCard item={item} kk={kk} /></li>)}</ul>
      {busy && page && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Обновление обращений"} compact />}
      {page?.next_cursor && !busy && !error && <ScrollBoundary key={page.next_cursor} onReach={() => void load(page.next_cursor!)} />}
    </>}
  </main>;
}

function App() {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem("resident-lang") === "kk" ? "kk" : "ru");
  const [miniReady, setMiniReady] = useState(false);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState(() => getAuthCallbackError() ? "Telegram: вход отменён / кіру тоқтатылды" : "");
  const [invite, setInvite] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  const [route, setRoute] = useState(() => window.location.hash || linkedRoute);
  useEffect(() => {
    const update = () => setRoute(window.location.hash);
    addEventListener("hashchange", update);
    addEventListener("popstate", update);
    return () => { removeEventListener("hashchange", update); removeEventListener("popstate", update); };
  }, []);
  const kk = lang === "kk";
  const client = getSupabase();
  useEffect(() => { if (!miniApp && linkedRoute && !window.location.hash) window.location.hash = linkedRoute; }, []);
  useEffect(() => {
    if (miniApp) {
      telegram?.ready();
      telegram?.expand();
      void startTelegramSession().then(target => {
        window.location.hash = target;
        setMiniReady(true);
      }).catch(cause => { setError((cause as Error).message); setSession(null); });
      return;
    }
    if (!client) { setSession(null); return; }
    const { data } = client.auth.onAuthStateChange((event, value) => {
      setSession(value);
      if (!value) setHasProfile(false);
      if (value && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
        const target = sessionStorage.getItem("resident-return-route");
        sessionStorage.removeItem("resident-return-route");
        if (target && /^#(?:(?:requests|applications)|community\/(?:publications|documents|polls|initiatives|incidents))\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target) && !window.location.hash) {
          window.location.hash = target;
        }
      }
      if (event === "INITIAL_SESSION" && !value && hadPkceCodeAtLoad()) setError("Сеанс не создан. Войдите ещё раз. / Қайта кіріңіз.");
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  useEffect(() => { document.documentElement.lang = lang; localStorage.setItem("resident-lang", lang); }, [lang]);
  async function login() {
    if (!client) return;
    setRemoved(false);
    const currentRoute = window.location.hash || linkedRoute;
    if (/^#(?:(?:requests|applications)|community\/(?:publications|documents|polls|initiatives|incidents))\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(currentRoute)) sessionStorage.setItem("resident-return-route", currentRoute);
    const result = await signInWithTelegram(client);
    setError(result.error ?? "");
  }
  async function leave() {
    try {
      if (miniApp) {
        await endTelegramSession();
        setMiniReady(false);
        setHasProfile(false);
        setSession(null);
      } else if (hasProfile) await logout();
      else await client?.auth.signOut({ scope: "local" });
    } catch (cause) { setError((cause as Error).message); }
  }
  const profileActions = <Button variant="outline" onClick={() => void leave()}>{kk ? "Шығу" : "Выйти"}</Button>;
  return <div className="resident-ui" data-signed-in={hasProfile || undefined}>
    {(session || miniReady || invite) && <header className="resident-topbar">
      <a href="#/"><BrandLogo caption={kk ? "Тұрғын кабинеті" : "Кабинет жителя"} /></a>
      <ResidentIdentity active={hasProfile} />
      {!hasProfile && <div className="actions"><Button variant="outline" onClick={() => setLang(kk ? "ru" : "kk")}>{kk ? "Русский" : "Қазақша"}</Button>{session && profileActions}</div>}
    </header>}
    {session || miniReady ? <ResidentRegistration key={session?.user.id ?? "telegram"} lang={lang} onLanguage={setLang} profileActions={profileActions}
      initialInvite={Boolean(pendingInvite())} onAccessChange={setHasProfile} requests={<Requests route={route} lang={lang} />}
      applications={<ResidentApplications key={route} initialRoute={route} lang={lang} />}
      onDeleted={async () => { setRemoved(true); if (miniApp) await leave(); else await client?.auth.signOut({ scope: "local" }); }} /> : invite ? <>
      <PremisesInvite lang={lang} onClose={() => setInvite(false)} onLogin={login} />
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    </> : <main className="login">
      <Card className="w-full max-w-sm">
        <CardHeader className="justify-items-center text-center">
          <BrandLogo size={32} caption={kk ? "Мүлік иелерінің бірлестігі" : true} layout="stacked" />
          <CardTitle><h1 className="mt-3">{kk ? "Тұрғындарға арналған кіру" : "Вход для Жителей"}</h1></CardTitle>
          <CardDescription>
            {kk ? "Мұнар Тау ТК тұрғындарының кабинеті. Кіру үшін Telegram пайдаланыңыз."
              : "Кабинет для жителей ЖК Мунар Тау. Для входа используйте Telegram."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {removed && <p role="status">{kk ? "Сауалнама кері қайтарылды." : "Анкета отозвана."}</p>}
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {session === undefined ? <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка профиля"} compact />
            : miniApp ? <Button onClick={() => telegram?.close()}>{kk ? "Telegram-ға оралу" : "Вернуться в Telegram"}</Button>
            : <>
              <Button disabled={!client} onClick={() => void login()}>{kk ? "Telegram арқылы кіру" : "Войти через Telegram"}</Button>
              {!client && <p role="status">{kk ? "Кіру бапталмаған." : "Вход в этой среде ещё не настроен."}</p>}
              <div className="resident-login-links">
                <Button variant="ghost" disabled={!client} onClick={() => { setError(""); setInvite(true); }}>
                  {kk ? "Шақыруды қабылдау" : "Принять приглашение"}
                </Button>
                <Button variant="ghost" onClick={() => setLang(kk ? "ru" : "kk")}>{kk ? "Русский" : "Қазақша"}</Button>
              </div>
            </>}
        </CardContent>
      </Card>
    </main>}</div>;
}

createRoot(document.getElementById("root")!).render(<App />);
