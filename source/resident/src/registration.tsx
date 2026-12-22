import { lazyPage } from "@munar/client/lazy-page";
import { ResidentBack, ResidentLink, ResidentSelect, ResidentStartup } from "./presentation";
import { PremisesInvite } from "./premises-invite";
import { premisesLinks, ResidentHome, ResidentNav } from "./shell";
import { ResidentNotices, useResidentNotices } from "./notices";
import { premisesAccessRoute } from "./premises-model";
import { CircleHelp, SlidersHorizontal } from "lucide-react";
import { Alert, AlertDescription, Badge, Button, Card, CardContent, Input, Label, LoadingPlaceholder } from "@munar/ui";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiClientError, apiFetch, miniApp } from "./api";
import { usePageRefresh } from "@munar/client/use-page-refresh";

type Lang = "ru" | "kk";
type State = "pending_review" | "need_clarification" | "rejected" | "approved" | "disputed" | "withdrawn";
interface Registration {
  state: State;
  version: number;
  full_name: string | null;
  phone_e164: string | null;
  language: Lang | null;
  decided_reason: string | null;
  correction_pending: boolean;
  updated_at: string;
}

interface RegistrationStatus {
  access: boolean;
  registration: Registration | null;
  actions: { submit: boolean; edit: boolean; delete: boolean };
  terms: { version: string; ru: string; kk: string } | null;
  profileUnavailable?: boolean;
}

const path = "/v1/resident/registration";

async function loadRegistration(): Promise<RegistrationStatus> {
  try {
    return await apiFetch<RegistrationStatus>(path);
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.code !== "NOT_FOUND") throw error;
    // Until the server exposes registration, its existing API still authorizes a resident's requests.
    await apiFetch("/v1/resident/requests", { query: { limit: "1" } });
    return {
      access: true, registration: null, terms: null, profileUnavailable: true,
      actions: { submit: false, edit: false, delete: false },
    };
  }
}

const copy = {
  ru: {
    profile: "Профиль и регистрация", requests: "Мои обращения", refresh: "Обновить статус",
    updated: "Обновлено", missing: "Анкета ещё не подана.", registered: "Профиль подтверждён.",
    submit: "Подать анкету", edit: "Исправить данные", remove: "Удалить анкету",
    pending_review: "Анкета на проверке", need_clarification: "Нужно уточнить данные",
    rejected: "Анкета отклонена", disputed: "Анкета на рассмотрении спора", approved: "Анкета подтверждена", withdrawn: "Анкета отозвана",
    correction: "Пока ОСИ проверяет исправления, прежние подтверждённые данные и доступ действуют.",
    name: "Имя и фамилия", phone: "Телефон", language: "Язык анкеты", cancel: "Отмена",
    terms: "Условия обработки персональных данных", agree: "Я согласен на обработку данных на этих условиях",
    missingTerms: "ОСИ ещё не опубликовало условия обработки данных. Проверьте статус позже.",
    introduction: "После подтверждения анкеты вы сможете подавать обращения в ОСИ.",
    send: "Отправить на проверку", save: "Отправить исправления",
    confirmHeading: "Прекратить доступ?", confirm: "Подтвердить удаление",
    consequences: "Анкета будет отозвана. Доступ, сеансы, связи с помещениями и служебные полномочия прекратятся. История обращений сохранится. Чтобы восстановить доступ, понадобится новая проверка ОСИ.",
    pendingConsequences: "Анкета будет отозвана и ОСИ прекратит её проверку. Для повторной подачи войдите заново.",
    error: "Не удалось выполнить действие. Проверьте соединение и повторите попытку.",
    conflict: "Данные или условия изменились. Проверьте свежий статус и сверите введённые данные перед отправкой.",
    invalid: "Проверьте введённые данные.",
    denied: "Действие недоступно для вашего профиля.",
    noProfile: "Вход выполнен. Сервер ОСИ пока не смог связать его с профилем жителя.",
    telegramIdUnavailable: "Telegram подтвердил вход, но для связи с профилем ОСИ нужен числовой идентификатор. После обновления настроек входа войдите через Telegram заново.",
    profileUnavailable: "Просмотр и изменение анкеты станут доступны после обновления сервера.",
    stateChanged: "Действие недоступно в текущем состоянии. Проверьте статус анкеты.",
    sent: "Анкета отправлена. ОСИ проверит данные. Решение или запрос на уточнение появится на этом экране.",
    saved: "Исправления отправлены в ОСИ.",
  },
  kk: {
    profile: "Профиль және тіркелу", requests: "Менің өтініштерім", refresh: "Күйді жаңарту",
    updated: "Жаңартылды", missing: "Сауалнама әлі жіберілмеген.", registered: "Профиль расталды.",
    submit: "Сауалнама жіберу", edit: "Деректерді түзету", remove: "Сауалнаманы жою",
    pending_review: "Сауалнама тексеріліп жатыр", need_clarification: "Деректерді нақтылау қажет",
    rejected: "Сауалнама қабылданбады", disputed: "Сауалнама бойынша дау қаралуда", approved: "Сауалнама расталды", withdrawn: "Сауалнама кері қайтарылды",
    correction: "ОСИ түзетулерді тексергенше бұрын расталған деректер мен қолжетімділік сақталады.",
    name: "Аты-жөні", phone: "Телефон", language: "Сауалнама тілі", cancel: "Бас тарту",
    terms: "Дербес деректерді өңдеу шарттары", agree: "Деректерімді осы шарттармен өңдеуге келісемін",
    missingTerms: "ОСИ деректерді өңдеу шарттарын әлі жариялаған жоқ. Күйді кейінірек тексеріңіз.",
    introduction: "МИБ сауалнаманы растағаннан кейін өтініш бере аласыз.",
    send: "Тексеруге жіберу", save: "Түзетулерді жіберу",
    confirmHeading: "Қолжетімділік тоқтатылсын ба?", confirm: "Жоюды растау",
    consequences: "Сауалнама кері қайтарылады. Қолжетімділік, сеанстар, үй-жайлармен байланыстар және қызметтік өкілеттіктер тоқтатылады. Өтініштер тарихы сақталады. Қолжетімділікті қалпына келтіру үшін ОСИ қайта тексереді.",
    pendingConsequences: "Сауалнама кері қайтарылады және ОСИ оны тексеруді тоқтатады. Қайта жіберу үшін қайта кіріңіз.",
    error: "Әрекетті орындау мүмкін болмады. Байланысты тексеріп, қайталап көріңіз.",
    conflict: "Деректер не шарттар өзгерді. Жібермес бұрын соңғы күйді және енгізген деректерді тексеріңіз.",
    invalid: "Енгізілген деректерді тексеріңіз.",
    denied: "Бұл әрекет профиліңізге қолжетімді емес.",
    noProfile: "Кіру орындалды. ОСИ сервері оны тұрғынның профилімен әлі байланыстыра алмады.",
    telegramIdUnavailable: "Telegram кіруді растады. ОСИ профилімен байланыстыру үшін сандық идентификатор қажет. Кіру баптаулары жаңартылған соң Telegram арқылы қайта кіріңіз.",
    profileUnavailable: "Сервер жаңартылған соң сауалнаманы қарап, өзгерте аласыз.",
    stateChanged: "Әрекет осы күйде қолжетімді емес. Сауалнама күйін тексеріңіз.",
    sent: "Сауалнама жіберілді. МИБ деректерді тексереді. Шешім немесе деректерді нақтылау сұрауы осы экранда көрсетіледі.",
    saved: "Түзетулер ОСИ-ге жіберілді.",
  },
};

function localizedError(error: unknown, words: typeof copy.ru) {
  if (error instanceof ApiClientError) {
    if (error.code === "NO_PROFILE") return words.noProfile;
    if (error.code === "TELEGRAM_ID_UNAVAILABLE") return words.telegramIdUnavailable;
    switch (error.code) {
      case "VALIDATION_FAILED": return words.invalid;
      case "FORBIDDEN": return words.denied;
      case "CONCURRENT_MODIFICATION": return words.conflict;
      case "INVALID_TRANSITION": return words.stateChanged;
    }
  }
  return words.error;
}

const ResidentPublications = lazyPage(() => import("./publications").then(m => m.ResidentPublications));
const ResidentCommunityCard = lazyPage(() => import("./community").then(m => m.ResidentCommunityCard));
const ResidentAlertCard = lazyPage(() => import("./alerts").then(m => m.ResidentAlertCard));
const ResidentAlerts = lazyPage(() => import("./alerts").then(m => m.ResidentAlerts));
const ResidentPollCard = lazyPage(() => import("./polls").then(m => m.ResidentPollCard));
const ResidentPolls = lazyPage(() => import("./polls").then(m => m.ResidentPolls));
const ResidentHelp = lazyPage(() => import("./help").then(m => m.ResidentHelp));
const ResidentSettings = lazyPage(() => import("./settings").then(m => m.ResidentSettings));
const ResidentPremises = lazyPage(() => import("./premises").then(m => m.ResidentPremises));
const PremisesAccesses = lazyPage(() => import("./premises-accesses").then(m => m.PremisesAccesses));

export function ResidentRegistration({ lang, requests, applications, onDeleted, onAccessChange, initialInvite, invitationLink, header, profileActions, onLanguage }: {
  lang: Lang;
  requests: ReactNode;
  applications: ReactNode;
  header: ReactNode;
  profileActions: ReactNode;
  onLanguage: (lang: Lang) => void;
  initialInvite: boolean;
  invitationLink?: string;
  onDeleted: () => Promise<void>;
  onAccessChange: (profile: { name?: string | null } | null) => void;
}) {
  const words = copy[lang];
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<"sent" | "saved" | null>(null);
  const [viewInvite, setViewInvite] = useState(() => initialInvite || Boolean(invitationLink) || window.location.hash === "#accept-invite");
  const [directInvitation, setDirectInvitation] = useState(invitationLink);
  const [route, setRoute] = useState(() => window.location.hash);
  const viewProfile = route === "#profile";
  const [operation, setOperation] = useState<"submit" | "edit" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [formLang, setFormLang] = useState<Lang>(lang);
  const [consent, setConsent] = useState(false);
  const [deleteKey, setDeleteKey] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const requestNumber = useRef(0);
  const openRegistrationAtLaunch = useRef(miniApp && route === "#/" && !viewInvite);

  async function refresh() {
    const current = ++requestNumber.current;
    try {
      const result = await loadRegistration();
      if (current === requestNumber.current) {
        setStatus(result);
        setError(null);
        const openForm = openRegistrationAtLaunch.current && window.location.hash === "#/" &&
          !result.access && !result.registration && result.actions.submit && result.terms;
        openRegistrationAtLaunch.current = false;
        if (openForm) open("submit");
      }
    } catch (error) {
      if (current === requestNumber.current) {
        if (error instanceof ApiClientError && [401, 403].includes(error.status)) setStatus(null);
        setError(error);
      }
    }
  }

  useEffect(() => {
    void refresh();
    return () => { requestNumber.current++; };
  }, []);
  const hasAccess = status?.access ?? false;
  const notices = useResidentNotices(hasAccess);
  const fullName = status?.registration?.full_name;
  useLayoutEffect(() => { onAccessChange(hasAccess ? { name: fullName } : null); }, [hasAccess, fullName, onAccessChange]);
  usePageRefresh(refresh, !busy && operation === null && (viewProfile || !status?.access));

  function open(next: "submit" | "edit" | "delete") {
    setError(null);
    setNotice(null);
    setName(status?.registration?.full_name ?? "");
    setPhone(status?.registration?.phone_e164 ?? "");
    setFormLang(status?.registration?.language ?? lang);
    setConsent(false);
    if (next === "delete") setDeleteKey(crypto.randomUUID());
    window.history.pushState(null, "", "#registration-form");
    setRoute("#registration-form");
    setOperation(next);
  }

  useEffect(() => {
    function back() {
      setOperation(null);
      setViewInvite(window.location.hash === "#accept-invite");
      setRoute(window.location.hash);
    }
    window.addEventListener("popstate", back);
    window.addEventListener("hashchange", back);
    return () => {
      window.removeEventListener("popstate", back);
      window.removeEventListener("hashchange", back);
    };
  }, []);

  useEffect(() => {
    if (operation) heading.current?.focus();
  }, [operation]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation || !status) return;
    setBusy(true);
    setError(null);
    requestNumber.current++;
    try {
      if (operation === "delete") {
        await apiFetch(path, {
          method: "DELETE", idempotencyKey: deleteKey,
          body: { expected_version: status.registration?.version },
        });
        await onDeleted();
        return;
      }
      const updated = await apiFetch<RegistrationStatus>(path, {
        method: operation === "edit" ? "PATCH" : "POST",
        body: {
          full_name: name.trim(), phone_e164: phone.trim(), language: formLang,
          ...(operation === "edit" ? { expected_version: status.registration?.version }
            : { consent, terms_version: status.terms?.version }),
        },
      });
      setStatus(updated);
      setNotice(operation === "edit" ? "saved" : "sent");
      if (window.location.hash === "#registration-form") window.history.back();
    } catch (error) {
      if (error instanceof ApiClientError && ["CONCURRENT_MODIFICATION", "INVALID_TRANSITION"].includes(error.code)) {
        setConsent(false);
        await refresh();
        if (operation === "delete" && window.location.hash === "#registration-form") window.history.back();
      }
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  function openInvite() {
    setDirectInvitation(undefined);
    window.history.pushState({ residentInvite: true }, "", "#accept-invite");
    setViewInvite(true);
  }
  if (viewInvite) return <>{header}<PremisesInvite lang={lang} invitationLink={directInvitation} onAccepted={() => void refresh()} onClose={() => {
    setDirectInvitation(undefined);
    if (window.history.state?.residentInvite) window.history.back();
    else {
      window.history.replaceState(null, "", status?.access ? "#requests" : "#profile");
      setRoute(window.location.hash);
      setViewInvite(false);
    }
  }} /></>;
  if (!status && error == null) return <ResidentStartup lang={lang} />;
  const accessRoute = route.replace(/^#settings\/accesses(?=\/|$)/, premisesAccessRoute);
  const accessPage = accessRoute === premisesAccessRoute || route === "#premises/accesses";
  const accessMode = accessRoute === `${premisesAccessRoute}/invite` || route === "#premises/invite" ? "invite"
    : accessRoute === `${premisesAccessRoute}/bind` || route === "#premises/bind" ? "bind" : undefined;
  const accessReview = accessRoute.match(/^#(?:profile\/accesses|premises)\/reviews\/([a-f0-9-]+)$/i)?.[1];
  const showAccesses = status?.access && (accessPage || accessMode || accessReview);
  function openAccessPage(segment: string) {
    const target = `${premisesAccessRoute}/${segment}`;
    window.history.pushState({ residentAccesses: true }, "", target);
    setRoute(target);
  }
  function closeAccessPage() {
    if (!accessPage && window.history.state?.residentAccesses) window.history.back();
    else {
      const target = accessPage ? "#profile" : premisesAccessRoute;
      window.history.replaceState(null, "", target);
      setRoute(target);
    }
  }
  const section = route.replace(/^#/, "").split("/")[0] ?? "";
  const showPremises = status?.access && section === "premises" && !showAccesses;
  const showApplications = status?.access && section === "applications";
  const showRequests = status?.access && section === "requests";
  const showNotices = status?.access && section === "notices";
  const showPublications = status?.access && (section === "publications" || route.startsWith("#community/publications/"));
  const showCommunity = status?.access && section === "community" && !showPublications;
  const showAlerts = status?.access && section === "alerts";
  const showPolls = status?.access && section === "polls";
  const alert = /^#alerts\/(incident|outage)\/([0-9a-f-]{36})$/i.exec(route);
  const poll = /^#polls\/([0-9a-f-]{36})$/i.exec(route);
  const showSettings = status?.access && section === "settings" && !showAccesses;
  const showHelp = status?.access && section === "help";
  const showHome = status?.access && section === "";
  const showRegistration = !showHome && !showRequests && !showApplications && !showPremises && !showNotices && !showPublications && !showCommunity && !showAlerts && !showPolls && !showSettings && !showHelp && !showAccesses;
  const registration = status?.registration;
  const updatedAt = registration
    ? new Intl.DateTimeFormat(lang === "kk" ? "kk-KZ" : "ru-KZ", {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty",
    }).format(new Date(registration.updated_at))
    : null;
  return <>
    {header}
    {status?.access && <ResidentNav lang={lang} disabled={busy} noticeCount={notices.unread} active={section === "publications" ? "" : section === "community" ? "notices" : section === "help" && route === "#help" ? "" : ["premises", "settings", "registration-form", "help"].includes(section) ? "profile" : section} />}
    {showHome && <ResidentHome lang={lang} name={registration?.full_name} />}
    <Suspense fallback={<LoadingPlaceholder label={lang === "kk" ? "Жүктелуде" : "Загрузка раздела"} />}>
      {showRequests && requests}
      {showApplications && applications}
      {showPremises && <ResidentPremises lang={lang} />}
      {showNotices && <ResidentNotices lang={lang} feed={notices} />}
      {showPublications && <ResidentPublications key={route} route={route} lang={lang} />}
      {showCommunity && <ResidentCommunityCard key={route} route={route} lang={lang} />}
      {showAlerts && (alert
        ? <ResidentAlertCard key={route} target={{ kind: alert[1] === "incident" ? "incident" : "outage", id: alert[2]! }}
            lang={lang} onBack={() => { window.location.hash = "#alerts"; }} />
        : <ResidentAlerts lang={lang} />)}
      {showPolls && (poll
        ? <ResidentPollCard key={route} id={poll[1]!} lang={lang} onBack={() => { window.location.hash = "#polls"; }} />
        : <ResidentPolls lang={lang} />)}
      {showSettings && <ResidentSettings lang={lang} onLanguage={onLanguage} />}
      {showAccesses && <PremisesAccesses key={route} lang={lang} mode={accessMode} reviewId={accessReview}
        onClose={closeAccessPage} openMode={openAccessPage} openReview={id => openAccessPage(`reviews/${id}`)}
        acceptInvitation={<Button variant="outline" onClick={openInvite}>{lang === "kk" ? "Шақыру сілтемесін енгізу" : "Ввести ссылку-приглашение"}</Button>} />}
      {showHelp && <ResidentHelp lang={lang} fromProfile={route === "#help/profile"} />}
    </Suspense>
    {showRegistration && <main>
      {operation && operation !== "delete" && <ResidentBack lang={lang} disabled={busy} onClick={() => window.history.back()} />}
      <h1 ref={operation && operation !== "delete" ? heading : undefined} tabIndex={operation && operation !== "delete" ? -1 : undefined}>
        {operation === "edit" ? (lang === "kk" ? "Сауалнама деректерін түзету" : "Исправить данные анкеты")
          : operation === "submit" ? words.submit : status?.access ? "Профиль" : words.profile}
      </h1>
      {error != null && <Alert variant="destructive"><AlertDescription>{localizedError(error, words)}</AlertDescription></Alert>}
      {notice && <p role="status">{words[notice]}</p>}
      {(!operation || operation === "delete") && <Card><CardContent className="registration-panel">
        {registration?.full_name && registration.state !== "withdrawn" && <h2>{registration.full_name}</h2>}
        {registration?.phone_e164 && registration.state !== "withdrawn" && <p>{registration.phone_e164}</p>}
        {status && (registration ? <Badge className="resident-profile-state" variant={registration.state === "approved" ? "success-light" : "secondary"}>
          {registration.state === "approved" ? (lang === "kk" ? "Расталды" : "Подтверждена") : words[registration.state]}
        </Badge> : <p>{status.profileUnavailable ? words.profileUnavailable : status.access ? words.registered : words.missing}</p>)}
        {!status?.access && registration && updatedAt && <p>{words.updated} · <time dateTime={registration.updated_at}>{updatedAt}</time></p>}
        {registration?.decided_reason && <p>{registration.decided_reason}</p>}
        {registration?.correction_pending && <p>{words.correction}</p>}
        {status && !status.access && !status.terms && status.actions.submit && <p>{words.missingTerms}</p>}
        <div className="actions">
          {status?.actions.submit && status.terms && <Button onClick={() => open("submit")}>{words.submit}</Button>}
          {status?.actions.edit && <Button variant="outline" disabled={busy || operation === "delete"} onClick={() => open("edit")}>{words.edit}</Button>}
          {status?.actions.delete && <Button variant="destructive" aria-expanded={operation === "delete"} disabled={busy || operation === "delete"} onClick={() => open("delete")}>{words.remove}</Button>}
          {!status?.access && <>
            {!miniApp && <Button variant="outline" onClick={openInvite}>{lang === "kk" ? "Шақыру сілтемесін енгізу" : "Ввести ссылку-приглашение"}</Button>}
            <Button variant="outline" onClick={() => { setError(null); void refresh(); }}>{words.refresh}</Button>
          </>}
        </div>
        {operation === "delete" && <form className="registration-panel" onSubmit={submit} aria-busy={busy}>
          <h2 className="resident-delete-note" tabIndex={-1} ref={heading}>{status?.access ? words.consequences : words.pendingConsequences}</h2>
          <div className="actions">
            <Button type="submit" variant="destructive" disabled={busy || !status?.actions.delete}>{words.remove}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(null); window.history.back(); }}>{words.cancel}</Button>
          </div>
        </form>}
      </CardContent></Card>}
      {status?.access && (!operation || operation === "delete") && <>
        <div className="resident-profile-links">
          {premisesLinks.map(({ href, Icon, detail, ...titles }) => <ResidentLink key={href} href={href} icon={Icon}
            title={titles[lang]} detail={detail[lang]} />)}
          <ResidentLink href="#settings" icon={SlidersHorizontal} title={lang === "kk" ? "Баптаулар" : "Настройки"}
            detail={lang === "kk" ? "Тіл және хабарламаларды жеткізу" : "Язык и доставка уведомлений"} />
          <ResidentLink href="#help/profile" icon={CircleHelp} title={lang === "kk" ? "Анықтама" : "Справка"}
            detail={lang === "kk" ? "Өтініш беру және рұқсат алу" : "Как подать обращение и оформить пропуск"} />
        </div>
        <div className="actions">{profileActions}</div>
      </>}
      {operation && operation !== "delete" && <Card><CardContent>
        <form className="registration-panel" onSubmit={submit} aria-busy={busy}>
            {operation === "submit" && <p>{words.introduction}</p>}
            <div><Label htmlFor="registration-language">{lang === "kk" ? "Тіл" : "Язык"}</Label>
              <ResidentSelect id="registration-language" value={formLang} disabled={busy} onChange={event => {
                setFormLang(event.target.value === "kk" ? "kk" : "ru"); setConsent(false);
              }}>
                <option value="ru" lang="ru">Русский</option><option value="kk" lang="kk">Қазақша</option>
              </ResidentSelect></div>
            <div><Label htmlFor="registration-name">{words.name}</Label>
              <Input id="registration-name" autoComplete="name" required maxLength={250} disabled={busy}
                value={name} onChange={event => setName(event.target.value)} /></div>
            <div><Label htmlFor="registration-phone">{words.phone}</Label>
              <Input id="registration-phone" type="tel" autoComplete="tel" required disabled={busy}
                value={phone} onChange={event => setPhone(event.target.value)} /></div>
            {operation === "submit" && (status?.terms ? <>
              <details key={status.terms.version} open>
                <summary>{words.terms}</summary>
                <p className="registration-terms" lang={formLang}>{status.terms[formLang]}</p>
              </details>
              <label className="registration-checkbox">
                <input type="checkbox" required checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />
                {words.agree}
              </label>
            </> : <p>{words.missingTerms}</p>)}
          <div className="actions">
            <Button type="submit" disabled={busy || !status?.actions[operation] || (operation === "submit" && (!status?.terms || !consent))}>{words.send}
            </Button>
            <Button type="button" variant="outline" disabled={busy}
              onClick={() => { setError(null); window.history.back(); }}>{words.cancel}</Button>
          </div>
        </form>
      </CardContent></Card>}
    </main>}
  </>;
}
