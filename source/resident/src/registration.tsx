import { PremisesInvite } from "./premises-invite";
import { ResidentPremises } from "./premises";
import { Alert, AlertDescription, Button, Card, CardContent, Input, Label } from "@munar/ui";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiClientError, apiFetch } from "../../admin/src/lib/api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";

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
const keepSession = { redirectOnUnauthorized: false };

async function loadRegistration(): Promise<RegistrationStatus> {
  try {
    return await apiFetch<RegistrationStatus>(path, keepSession);
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.code !== "NOT_FOUND") throw error;
    // Until the server exposes registration, its existing API still authorizes a resident's requests.
    await apiFetch("/v1/resident/requests", { ...keepSession, query: { limit: "1" } });
    return {
      access: true, registration: null, terms: null, profileUnavailable: true,
      actions: { submit: false, edit: false, delete: false },
    };
  }
}

const copy = {
  ru: {
    profile: "Профиль и регистрация", requests: "Мои обращения", refresh: "Обновить статус",
    updated: "Обновлено", loading: "Загрузка…", missing: "Анкета ещё не подана.", registered: "Профиль подтверждён.",
    submit: "Подать анкету", edit: "Исправить данные", remove: "Удалить анкету",
    pending_review: "Анкета на проверке", need_clarification: "Нужно уточнить данные",
    rejected: "Анкета отклонена", disputed: "Анкета на рассмотрении спора", approved: "Анкета подтверждена", withdrawn: "Анкета отозвана",
    correction: "Пока ОСИ проверяет исправления, прежние подтверждённые данные и доступ действуют.",
    name: "Имя и фамилия", phone: "Телефон", language: "Язык анкеты", cancel: "Отмена",
    terms: "Условия обработки персональных данных", agree: "Я согласен на обработку данных на этих условиях",
    missingTerms: "ОСИ ещё не опубликовало условия обработки данных. Проверьте статус позже.",
    send: "Отправить на проверку", save: "Отправить исправления",
    confirmHeading: "Прекратить доступ?", confirm: "Подтвердить удаление",
    consequences: "Анкета будет отозвана. Доступ, сеансы, связи с помещениями и служебные полномочия прекратятся. История обращений сохранится. Чтобы восстановить доступ, понадобится новая проверка ОСИ.",
    pendingConsequences: "Анкета будет отозвана и ОСИ прекратит её проверку. Для повторной подачи войдите заново.",
    error: "Не удалось выполнить действие. Проверьте соединение и повторите попытку.",
    conflict: "Данные или условия изменились. Проверьте свежий статус и сверите введённые данные перед отправкой.",
    invalid: "Проверьте имя, телефон и согласие на обработку данных.",
    denied: "Действие недоступно для вашего профиля.",
    noProfile: "Вход выполнен. Сервер ОСИ пока не смог связать его с профилем жителя.",
    telegramIdUnavailable: "Telegram подтвердил вход, но для связи с профилем ОСИ нужен числовой идентификатор. После обновления настроек входа войдите через Telegram заново.",
    sessionRejected: "Сервер не принял сеанс. Выйдите из приложения и войдите через Telegram ещё раз.",
    profileUnavailable: "Просмотр и изменение анкеты станут доступны после обновления сервера.",
    stateChanged: "Действие недоступно в текущем состоянии. Проверьте статус анкеты.",
    sent: "Анкета отправлена в ОСИ.", saved: "Исправления отправлены в ОСИ.",
  },
  kk: {
    profile: "Профиль және тіркелу", requests: "Менің өтініштерім", refresh: "Күйді жаңарту",
    updated: "Жаңартылды", loading: "Жүктелуде…", missing: "Сауалнама әлі жіберілмеген.", registered: "Профиль расталды.",
    submit: "Сауалнама жіберу", edit: "Деректерді түзету", remove: "Сауалнаманы жою",
    pending_review: "Сауалнама тексеріліп жатыр", need_clarification: "Деректерді нақтылау қажет",
    rejected: "Сауалнама қабылданбады", disputed: "Сауалнама бойынша дау қаралуда", approved: "Сауалнама расталды", withdrawn: "Сауалнама кері қайтарылды",
    correction: "ОСИ түзетулерді тексергенше бұрын расталған деректер мен қолжетімділік сақталады.",
    name: "Аты-жөні", phone: "Телефон", language: "Сауалнама тілі", cancel: "Бас тарту",
    terms: "Дербес деректерді өңдеу шарттары", agree: "Деректерімді осы шарттармен өңдеуге келісемін",
    missingTerms: "ОСИ деректерді өңдеу шарттарын әлі жариялаған жоқ. Күйді кейінірек тексеріңіз.",
    send: "Тексеруге жіберу", save: "Түзетулерді жіберу",
    confirmHeading: "Қолжетімділік тоқтатылсын ба?", confirm: "Жоюды растау",
    consequences: "Сауалнама кері қайтарылады. Қолжетімділік, сеанстар, үй-жайлармен байланыстар және қызметтік өкілеттіктер тоқтатылады. Өтініштер тарихы сақталады. Қолжетімділікті қалпына келтіру үшін ОСИ қайта тексереді.",
    pendingConsequences: "Сауалнама кері қайтарылады және ОСИ оны тексеруді тоқтатады. Қайта жіберу үшін қайта кіріңіз.",
    error: "Әрекетті орындау мүмкін болмады. Байланысты тексеріп, қайталап көріңіз.",
    conflict: "Деректер не шарттар өзгерді. Жібермес бұрын соңғы күйді және енгізген деректерді тексеріңіз.",
    invalid: "Аты-жөніңізді, телефонды және деректерді өңдеуге берген келісіміңізді тексеріңіз.",
    denied: "Бұл әрекет профиліңізге қолжетімді емес.",
    noProfile: "Кіру орындалды. ОСИ сервері оны тұрғынның профилімен әлі байланыстыра алмады.",
    telegramIdUnavailable: "Telegram кіруді растады. ОСИ профилімен байланыстыру үшін сандық идентификатор қажет. Кіру баптаулары жаңартылған соң Telegram арқылы қайта кіріңіз.",
    sessionRejected: "Сервер сеансты қабылдамады. Қолданбадан шығып, Telegram арқылы қайта кіріңіз.",
    profileUnavailable: "Сервер жаңартылған соң сауалнаманы қарап, өзгерте аласыз.",
    stateChanged: "Әрекет осы күйде қолжетімді емес. Сауалнама күйін тексеріңіз.",
    sent: "Сауалнама ОСИ-ге жіберілді.", saved: "Түзетулер ОСИ-ге жіберілді.",
  },
};

function localizedError(error: unknown, words: typeof copy.ru) {
  if (error instanceof ApiClientError) {
    if (error.code === "NO_PROFILE") return words.noProfile;
    if (error.code === "TELEGRAM_ID_UNAVAILABLE") return words.telegramIdUnavailable;
    if (error.status === 401) return words.sessionRejected;
    switch (error.code) {
      case "VALIDATION_FAILED": return words.invalid;
      case "FORBIDDEN": return words.denied;
      case "CONCURRENT_MODIFICATION": return words.conflict;
      case "INVALID_TRANSITION": return words.stateChanged;
    }
  }
  return words.error;
}

export function ResidentRegistration({ lang, requests, applications, onDeleted, onAccessChange, initialInvite }: {
  lang: Lang;
  requests: ReactNode;
  applications: ReactNode;
  initialInvite: boolean;
  onDeleted: () => Promise<void>;
  onAccessChange: (hasAccess: boolean) => void;
}) {
  const words = copy[lang];
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<"sent" | "saved" | null>(null);
  const [viewInvite, setViewInvite] = useState(() => initialInvite || window.location.hash === "#accept-invite");
  const [viewApplications, setViewApplications] = useState(() => window.location.hash === "#applications");
  const [viewProfile, setViewProfile] = useState(() => window.location.hash === "#profile");
  const [viewPremises, setViewPremises] = useState(() => window.location.hash.startsWith("#premises"));
  const [operation, setOperation] = useState<"submit" | "edit" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [formLang, setFormLang] = useState<Lang>(lang);
  const [consent, setConsent] = useState(false);
  const [deleteKey, setDeleteKey] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const requestNumber = useRef(0);

  async function refresh() {
    const current = ++requestNumber.current;
    try {
      const result = await loadRegistration();
      if (current === requestNumber.current) {
        setStatus(result);
        setError(null);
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
  useEffect(() => { onAccessChange(status?.access ?? false); }, [status?.access, onAccessChange]);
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
    setOperation(next);
  }

  useEffect(() => {
    function back() {
      setOperation(null);
      setViewInvite(window.location.hash === "#accept-invite");
      setViewApplications(window.location.hash === "#applications");
      setViewProfile(window.location.hash === "#profile");
      setViewPremises(window.location.hash.startsWith("#premises"));
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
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
          ...keepSession, method: "DELETE", idempotencyKey: deleteKey,
          body: { expected_version: status.registration?.version },
        });
        await onDeleted();
        return;
      }
      const updated = await apiFetch<RegistrationStatus>(path, {
        ...keepSession, method: operation === "edit" ? "PATCH" : "POST",
        body: {
          full_name: name.trim(), phone_e164: phone.trim(), language: formLang, consent,
          terms_version: status.terms?.version,
          ...(operation === "edit" ? { expected_version: status.registration?.version } : {}),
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
    window.history.pushState({ residentInvite: true }, "", "#accept-invite");
    setViewInvite(true);
  }
  if (viewInvite) return <PremisesInvite lang={lang} onAccepted={() => void refresh()} onClose={() => {
    if (window.history.state?.residentInvite) window.history.back();
    else {
      window.history.replaceState(null, "", status?.access ? "#requests" : "#profile");
      setViewProfile(!status?.access);
      setViewInvite(false);
    }
  }} />;
  const showPremises = status?.access && viewPremises;
  const showApplications = status?.access && viewApplications && !viewProfile && !showPremises;
  const showRequests = status?.access && !viewProfile && !showPremises && !showApplications;
  const registration = status?.registration;
  const updatedAt = registration
    ? new Intl.DateTimeFormat(lang === "kk" ? "kk-KZ" : "ru-KZ", {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty",
    }).format(new Date(registration.updated_at))
    : null;
  return <>
    {status?.access && <nav className="resident-nav actions" aria-label={words.profile}>
      <Button disabled={busy} variant={showApplications ? "default" : "outline"} aria-current={showApplications ? "page" : undefined}
        onClick={() => {
          if (showApplications) return;
          window.history.pushState(null, "", "#applications");
          setOperation(null);
          setViewProfile(false);
          setViewPremises(false);
          setViewApplications(true);
        }}>{lang === "kk" ? "Кіру өтінімдері" : "Заявки"}</Button>
      <Button disabled={busy} variant={showRequests ? "default" : "outline"} aria-current={showRequests ? "page" : undefined}
        onClick={() => {
          if (showPremises || showApplications) {
            setViewApplications(false);
            window.history.pushState(null, "", "#requests");
            setViewPremises(false);
          } else if (viewProfile) window.history.go(operation ? -2 : -1);
          else if (operation) window.history.back();
        }}>{words.requests}</Button>
      <Button disabled={busy} variant={showPremises ? "default" : "outline"} aria-current={showPremises ? "page" : undefined}
        onClick={() => {
          if (showPremises) return;
          window.history.pushState(null, "", "#premises");
          setOperation(null);
          setViewProfile(false);
          setViewPremises(true);
          setViewApplications(false);
        }}>{lang === "kk" ? "Үй-жайлар" : "Помещения"}</Button>
      <Button disabled={busy} variant={viewProfile ? "default" : "outline"} aria-current={viewProfile ? "page" : undefined}
        onClick={() => {
          if (!viewProfile && !operation) window.history.pushState(null, "", "#profile");
          setError(null);
          setViewPremises(false);
          setViewProfile(true);
          setViewApplications(false);
          if (!operation) void refresh();
        }}>{words.profile}</Button>
    </nav>}
    {status?.access && <div hidden={!showRequests}>{requests}</div>}
    {showApplications && applications}
    {showPremises && <ResidentPremises lang={lang} onAcceptInvite={openInvite} />}
    {!showRequests && !showPremises && !showApplications && <main>
      <h1>{words.profile}</h1>
      {error != null && <Alert variant="destructive"><AlertDescription>{localizedError(error, words)}</AlertDescription></Alert>}
      {notice && <p role="status">{words[notice]}</p>}
      {!status && error == null && <p role="status">{words.loading}</p>}
      {!operation && <Card><CardContent className="registration-panel">
        {status && <p>{status.profileUnavailable ? words.profileUnavailable : registration ? words[registration.state] : status.access ? words.registered : words.missing}</p>}
        {registration?.full_name && registration.state !== "withdrawn" && <p>{registration.full_name}</p>}
        {registration && updatedAt && <p>{words.updated} · <time dateTime={registration.updated_at}>{updatedAt}</time></p>}
        {registration?.decided_reason && <p>{registration.decided_reason}</p>}
        {registration?.correction_pending && <p>{words.correction}</p>}
        {status && !status.terms && (status.actions.submit || status.actions.edit) && <p>{words.missingTerms}</p>}
        <div className="actions">
          {status?.actions.submit && status.terms && <Button onClick={() => open("submit")}>{words.submit}</Button>}
          {status?.actions.edit && status.terms && <Button onClick={() => open("edit")}>{words.edit}</Button>}
          {status?.actions.delete && <Button variant="outline" onClick={() => open("delete")}>{words.remove}</Button>}
          <Button variant="outline" onClick={openInvite}>{lang === "kk" ? "Шақыруды қабылдау" : "Принять приглашение"}</Button>
          <Button variant="outline" onClick={() => { setError(null); void refresh(); }}>{words.refresh}</Button>
        </div>
      </CardContent></Card>}
      {operation && <Card><CardContent>
        <form className="registration-panel" onSubmit={submit} aria-busy={busy}>
          <h2 tabIndex={-1} ref={heading}>
            {operation === "delete" ? words.confirmHeading : operation === "edit" ? words.edit : words.submit}
          </h2>
          {operation === "delete" ? <p>{status?.access ? words.consequences : words.pendingConsequences}</p> : <>
            <div><Label htmlFor="registration-name">{words.name}</Label>
              <Input id="registration-name" autoComplete="name" required maxLength={250} disabled={busy}
                value={name} onChange={event => setName(event.target.value)} /></div>
            <div><Label htmlFor="registration-phone">{words.phone}</Label>
              <Input id="registration-phone" type="tel" autoComplete="tel" required disabled={busy}
                value={phone} onChange={event => setPhone(event.target.value)} /></div>
            <div><Label htmlFor="registration-language">{words.language}</Label>
              <select id="registration-language" value={formLang} disabled={busy} onChange={event => {
                setFormLang(event.target.value === "kk" ? "kk" : "ru"); setConsent(false);
              }}>
                <option value="ru" lang="ru">Русский</option><option value="kk" lang="kk">Қазақша</option>
              </select></div>
            {status?.terms ? <>
              <details key={status.terms.version} open>
                <summary>{words.terms}</summary>
                <p className="registration-terms" lang={formLang}>{status.terms[formLang]}</p>
              </details>
              <label className="registration-checkbox">
                <input type="checkbox" required checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />
                {words.agree}
              </label>
            </> : <p>{words.missingTerms}</p>}
          </>}
          <div className="actions">
            <Button type="submit" variant={operation === "delete" ? "destructive" : "default"}
              disabled={busy || !status?.actions[operation] || (operation !== "delete" && (!status?.terms || !consent))}>
              {operation === "delete" ? words.confirm : operation === "edit" ? words.save : words.send}
            </Button>
            <Button type="button" variant="outline" disabled={busy}
              onClick={() => { setError(null); window.history.back(); }}>{words.cancel}</Button>
          </div>
        </form>
      </CardContent></Card>}
    </main>}
  </>;
}
