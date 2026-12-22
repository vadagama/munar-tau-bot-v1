import { lazyPage } from "@munar/client/lazy-page";
import { ResidentStartup } from "./presentation";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Alert, AlertDescription } from "@munar/ui";
import "@munar/ui/theme.css";
import { useEffect, useLayoutEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { BrandLogo } from "@munar/client/brand-logo";
import { getSupabase } from "@munar/client/supabase";
import { logout } from "@munar/client/logout";
import { signInWithTelegram } from "@munar/client/telegram-auth";
import { getAuthCallbackError, hadPkceCodeAtLoad } from "@munar/client/auth-callback";
import { apiFetch, endTelegramSession, linkedRoute, miniApp, onSessionExpired, startTelegramSession, telegram } from "./api";
import { useSessionActivity } from "@munar/client/use-session-activity";
import { SESSION_ACTIVITY_PATH } from "../../core/src/auth/session";
import { PremisesInvite, pendingInvite } from "./premises-invite";
import { ResidentRegistration } from "./registration";
import { ResidentIdentity } from "./shell";
import { ADD_PREMISES_ROUTE } from "../../core/src/bot/resident-card-route";
import "./styles.css";

const Requests = lazyPage(() => import("./requests").then(m => m.Requests));
const ResidentApplications = lazyPage(() => import("./access-applications").then(m => m.ResidentApplications));

type Lang = "ru" | "kk";

function isReturnRoute(route: string) {
  return route === ADD_PREMISES_ROUTE || route === "#publications" || /^#(?:(?:requests|applications|publications|polls)|alerts\/(?:incident|outage)|community\/(?:publications|documents|polls|initiatives|incidents))\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/action)?$/i.test(route);
}

export function ResidentApp() {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem("resident-lang") === "kk" ? "kk" : "ru");
  const [miniSession, setMiniSession] = useState<Awaited<ReturnType<typeof startTelegramSession>> | null>(null);
  const miniReady = miniSession !== null;
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [error, setError] = useState(() => getAuthCallbackError() ? "Telegram: вход отменён / кіру тоқтатылды" : "");
  const [invite, setInvite] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [profile, setProfile] = useState<{ name?: string | null } | null>(null);
  const hasProfile = profile !== null;
  const [route, setRoute] = useState(() => window.location.hash || linkedRoute);
  useEffect(() => {
    const update = () => setRoute(window.location.hash);
    addEventListener("hashchange", update);
    addEventListener("popstate", update);
    return () => { removeEventListener("hashchange", update); removeEventListener("popstate", update); };
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [route]);
  const kk = lang === "kk";
  const client = getSupabase();
  useSessionActivity(!!session || miniReady, method => apiFetch(SESSION_ACTIVITY_PATH, { method }));
  useLayoutEffect(() => {
    if (!session && !miniReady) return;
    return onSessionExpired(() => {
      setProfile(null);
      setInvite(false);
      setMiniSession(null);
      setSession(null);
      setError("");
      if (!miniApp) void client?.auth.signOut({ scope: "local" }).catch(() => {
        // Экран входа уже показан, даже если сервер выхода недоступен.
      });
    });
  }, [client, session, miniReady]);
  useEffect(() => { if (!miniApp && linkedRoute && !window.location.hash) window.location.hash = linkedRoute; }, []);
  useEffect(() => {
    if (miniApp) {
      telegram?.ready();
      telegram?.expand();
      void startTelegramSession().then(result => {
        window.history.replaceState(null, "", result.route);
        setRoute(result.route);
        setMiniSession(result);
      }).catch(cause => { setError((cause as Error).message); setSession(null); });
      return;
    }
    if (!client) { setSession(null); return; }
    const { data } = client.auth.onAuthStateChange((event, value) => {
      setSession(value);
      if (!value) setProfile(null);
      if (value && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
        const target = sessionStorage.getItem("resident-return-route");
        sessionStorage.removeItem("resident-return-route");
        if (target && isReturnRoute(target) && !window.location.hash) {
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
    if (isReturnRoute(currentRoute)) sessionStorage.setItem("resident-return-route", currentRoute);
    const result = await signInWithTelegram(client);
    setError(result.error ?? "");
  }
  async function leave() {
    try {
      if (miniApp) {
        await endTelegramSession();
        setMiniSession(null);
        setProfile(null);
        setSession(null);
      } else if (hasProfile) await logout();
      else await client?.auth.signOut({ scope: "local" });
    } catch (cause) { setError((cause as Error).message); }
  }
  if (session === undefined && !miniReady) {
    return <div className="resident-ui"><ResidentStartup lang={lang} /></div>;
  }
  const profileActions = <Button variant="outline" onClick={() => void leave()}>{kk ? "Қолданбадан шығу" : "Выйти из приложения"}</Button>;
  const header = <header className="resident-topbar">
    <a href="#/"><BrandLogo size={32} caption={kk ? "Тұрғын кабинеті" : "Кабинет жителя"} /></a>
    <ResidentIdentity active={hasProfile} name={profile?.name ?? undefined} lang={lang} />
    {!hasProfile && <div className="actions"><Button variant="outline" onClick={() => setLang(kk ? "ru" : "kk")}>{kk ? "Русский" : "Қазақша"}</Button>{session && profileActions}</div>}
  </header>;
  return <div className="resident-ui" data-signed-in={hasProfile || undefined}>
    {session || miniReady ? <ResidentRegistration key={session?.user.id ?? "telegram"} lang={lang} onLanguage={setLang} header={header} profileActions={profileActions}
      initialInvite={!miniApp && Boolean(pendingInvite())} invitationLink={miniSession?.invitationLink} onAccessChange={setProfile} requests={<Requests route={route} lang={lang} />}
      applications={<ResidentApplications key={route} initialRoute={route} lang={lang} />}
      onDeleted={async () => { setRemoved(true); if (miniApp) await leave(); else await client?.auth.signOut({ scope: "local" }); }} /> : invite ? <>
      {header}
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
          {miniApp ? <Button onClick={() => telegram?.close()}>{kk ? "Telegram-ға оралу" : "Вернуться в Telegram"}</Button>
            : <>
              <Button disabled={!client} onClick={() => void login()}>{kk ? "Telegram арқылы кіру" : "Войти через Telegram"}</Button>
              {!client && <p role="status">{kk ? "Кіру бапталмаған." : "Вход в этой среде ещё не настроен."}</p>}
              <div className="resident-login-links">
                <Button variant="ghost" disabled={!client} onClick={() => { setError(""); setInvite(true); }}>
                  {kk ? "Шақыру сілтемесін енгізу" : "Ввести ссылку-приглашение"}
                </Button>
                <Button variant="ghost" lang={kk ? "ru" : "kk"} onClick={() => setLang(kk ? "ru" : "kk")}>
                  <span aria-hidden="true" className="text-base leading-none">{kk ? "🇷🇺" : "🇰🇿"}</span>
                  {kk ? "Русский" : "Қазақша"}
                </Button>
              </div>
            </>}
        </CardContent>
      </Card>
    </main>}</div>;
}
