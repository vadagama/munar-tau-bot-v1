import { lazyPage } from "@munar/client/lazy-page";
import { WorkerSelect } from "./worker-select";
import { BackLink } from "./back-link";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Bell,
  ChevronRight,
  ClipboardList,
  House,
  Languages,
  ShieldCheck,
  MessagesSquare,
  TicketCheck,
  UserRound,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LoadingPlaceholder,
} from "@munar/ui";
import { BrandLogo } from "@munar/client/brand-logo";
import { useSessionActivity } from "@munar/client/use-session-activity";
import { SESSION_ACTIVITY_PATH } from "../../core/src/auth/session";
import { ROLE_LABELS, ROLE_LABELS_KK } from "../../core/src/pdp/roles";
import {
  api,
  ApiError,
  configured,
  inTelegram,
  login,
  logout,
  startTelegram,
  supabase,
  telegram,
} from "./api";
import {
  dateText,
  endpoints,
  finished,
  type Kind,
  type Lang,
  langText,
  manager,
  type Me,
  type Notice,
  type Page,
  readStore,
  type RecordItem,
  title,
  writeStore,
} from "./model";
import "@munar/ui/theme.css";
import "./styles.css";

const ApplicationDetails = lazyPage(() => import("./cards").then(m => m.ApplicationDetails));
const RequestDetails = lazyPage(() => import("./cards").then(m => m.RequestDetails));
const TaskDetails = lazyPage(() => import("./cards").then(m => m.TaskDetails));
const RecordList = lazyPage(() => import("./record-list").then(m => m.RecordList));

const menu = [
  ["home", "Главная", "Басты бет", House],
  ["applications", "Заявки", "Өтінімдер", TicketCheck],
  ["tasks", "Задания", "Тапсырмалар", ClipboardList],
  ["notices", "Уведомления", "Хабарламалар", Bell],
  ["profile", "Профиль", "Профиль", UserRound],
] as const;
const requestLink = [
  "requests",
  "Обращения",
  "Өтініштер",
  MessagesSquare,
] as const;
const queues = { applications: menu[1], tasks: menu[2], requests: requestLink };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const targetPattern = /^(application|task|request)_([\da-f-]+)$/i;

function readRoute() {
  const fragment = location.hash.slice(1);
  if (inTelegram && new URLSearchParams(fragment).has("tgWebAppData")) {
    return "home";
  }
  return fragment || "home";
}

function follow(target: string | null) {
  const match = target?.match(targetPattern);
  if (match?.[2] && uuid.test(match[2])) {
    location.hash = match[1] + "s/" + match[2];
  }
}
function apiError(error: unknown) {
  return error instanceof Error ? error.message : "Не удалось выполнить запрос";
}
function blocked(error: unknown) {
  return error instanceof ApiError &&
    (error.status === 401 || error.code === "SESSION_EXPIRED");
}

function Shortcut(
  { path, label, icon: Icon, detail }: {
    path: string;
    label: string;
    icon: typeof House;
    detail?: string;
  },
) {
  return (
    <a className="resident-shortcut" href={"#" + path}>
      <span className="resident-shortcut-icon">
        <Icon size={18} aria-hidden="true" />
      </span>
      <span>
        <strong>{label}</strong>
        {detail && <small>{detail}</small>}
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </a>
  );
}

export function WorkerApp() {
  const [profile, setProfile] = useState<Me | null>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function expire() {
    setProfile(null);
    setError("Сеанс завершён. Войдите снова.");
    void logout().catch(() => {});
  }
  useSessionActivity(!!profile, method => api(SESSION_ACTIVITY_PATH, { method }).catch((cause: unknown) => {
    if (blocked(cause)) expire();
  }));
  useEffect(() => {
    let active = true;
    function signIn() {
      return api<Me>("/v1/meta/me").then((me) => {
        if (active) {
          setProfile(me);
          setError("");
        }
      }).catch((error) => {
        if (active) {
          setProfile(null);
          setError(blocked(error) ? "" : apiError(error));
        }
      });
    }
    if (inTelegram) {
      void startTelegram().then((target) => {
        if (active) {
          follow(target ?? new URLSearchParams(location.search).get("target"));
          return signIn();
        }
      })
        .catch((error) => {
          if (active) {
            setProfile(null);
            setError(apiError(error));
          }
        });
      return () => {
        active = false;
      };
    }
    if (!supabase) {
      setProfile(null);
      return;
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;
        if (!session) setProfile(null);
        else if (
          event === "INITIAL_SESSION" || event === "SIGNED_IN" ||
          event === "USER_UPDATED"
        ) {
          setTimeout(() => {
            if (active) void signIn();
          }, 0);
        }
      },
    );
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  async function exit() {
    setBusy(true);
    try {
      await logout();
      setProfile(null);
      setError("");
      history.replaceState(null, "", location.pathname);
      if (inTelegram) telegram?.close();
    } catch (error) {
      setError(apiError(error));
    } finally {
      setBusy(false);
    }
  }
  if (profile) {
    return (
      <Cabinet
        key={profile.profile.id}
        me={profile}
        updateMe={setProfile}
        exit={exit}
        leaving={busy}
        exitError={error}
        expire={expire}
      />
    );
  }
  return (
    <div className="resident-ui">
      <main className="login">
        <Card className="w-full max-w-sm">
          <CardHeader className="justify-items-center text-center">
            <BrandLogo size={32} caption layout="stacked" />
            <CardTitle>
              <h1>Вход для сотрудников</h1>
            </CardTitle>
            <CardDescription>
              Кабинет для сотрудников ОСИ «Мунар Тау». Для входа используйте
              Telegram.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {profile === undefined
              ? <LoadingPlaceholder label="Проверяем вход" compact />
              : (
                <>
                  {error && (
                    <Alert variant="destructive">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}
                  {!configured
                    ? <p role="status">Вход пока недоступен.</p>
                    : inTelegram
                    ? (
                      <Button onClick={() => location.reload()}>
                        Повторить вход
                      </Button>
                    )
                    : (
                      <Button
                        disabled={busy}
                        aria-busy={busy}
                        onClick={() => {
                          setBusy(true);
                          void login()?.then((result) => {
                            if (!result.ok) {
                              setError(result.error ?? "Вход недоступен");
                            }
                          }).catch((err) => setError(apiError(err))).finally(
                            () => setBusy(false),
                          );
                        }}
                      >
                        Войти через Telegram
                      </Button>
                    )}
                </>
              )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

function Cabinet(
  { me, updateMe, expire, exit, leaving, exitError }: {
    me: Me;
    updateMe: (me: Me) => void;
    expire: () => void;
    exit: () => void;
    leaving: boolean;
    exitError: string;
  },
) {
  const storage = "munar-worker:" + me.profile.id;
  const [lang, setLang] = useState<Lang>(() =>
    readStore(storage + ":lang", me.profile.language ?? "ru")
  );
  const [read, setRead] = useState<string[]>(() =>
    readStore(storage + ":read", [])
  );
  const [route, setRoute] = useState(readRoute);
  const [revision, reload] = useState(0);
  const [notices, setNotices] = useState<Notice[]>();
  const [noticeError, setNoticeError] = useState("");
  const [metrics, setMetrics] = useState<Partial<Record<Kind, string>>>({});
  const [filters, setFilters] = useState<Partial<Record<Kind, string>>>({});
  const positions = useRef(new Map<string, number>());
  const queuePages = useRef(
    new Map<string, { rows: RecordItem[]; next?: string }>(),
  );
  const [archive, setArchive] = useState(false);
  const senior = manager(me);
  const kinds: Kind[] = senior
    ? ["applications", "tasks", "requests"]
    : ["applications", "tasks"];
  const [section = "home", id] = route.split("/");
  const kind = kinds.find((item) => item === section);
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const label = (kind: Kind) => t(queues[kind][1], queues[kind][2]);

  useEffect(() => {
    document.documentElement.lang = lang;
    writeStore(storage + ":lang", lang);
  }, [lang, storage]);
  useEffect(() => {
    const change = () => setRoute(readRoute());
    window.addEventListener("hashchange", change);
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = previous;
      window.removeEventListener("hashchange", change);
    };
  }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, positions.current.get(route) ?? 0);
    const remember = () => {
      positions.current.set(route, window.scrollY);
    };
    window.addEventListener("scroll", remember);
    return () => window.removeEventListener("scroll", remember);
  }, [route]);
  useEffect(() => {
    const control = new AbortController();
    void api<Me>("/v1/meta/me", { signal: control.signal }).then(updateMe)
      .catch((error) => {
        if (
          !control.signal.aborted &&
          (blocked(error) || error instanceof ApiError && error.status === 403)
        ) expire();
      });
    return () => control.abort();
  }, [route, revision]);
  useEffect(() => {
    const control = new AbortController();
    setNoticeError("");
    void api<{ items: Notice[] }>("/v1/worker/notices", {
      signal: control.signal,
    }).then((data) => setNotices(data.items)).catch((error) => {
      if (control.signal.aborted) return;
      setNoticeError(apiError(error));
      if (blocked(error)) expire();
    });
    return () => control.abort();
  }, [route, revision, senior]);
  useEffect(() => {
    if (section !== "home") return;
    const control = new AbortController();
    for (const key of kinds) {
      void api<Page>(endpoints[key], { signal: control.signal }).then(
        (data) => {
          const count = data.items.filter((row) =>
            !finished.has(row.state) && row.state !== "draft"
          ).length;
          setMetrics((previous) => ({
            ...previous,
            [key]: String(count) +
              (data.has_more || data.next_cursor ||
                  key === "tasks" && data.items.length === 100
                ? "+"
                : ""),
          }));
        },
      ).catch(() => {});
    }
    return () => control.abort();
  }, [section, revision, senior]);

  function mark(ids: string[]) {
    const next = [...new Set([...read, ...ids])].slice(-500);
    setRead(next);
    writeStore(storage + ":read", next);
  }
  const eligibleNotices = notices?.filter((notice) =>
    senior || notice.section !== "requests"
  );
  const unread =
    eligibleNotices?.filter((notice) => !read.includes(notice.id)) ?? [];
  const active = section === "requests"
    ? "home"
    : section === "help"
    ? "profile"
    : section;
  const name = me.person.full_name;
  const roles = lang === "kk" ? ROLE_LABELS_KK : ROLE_LABELS;
  return (
    <div className="resident-ui" data-signed-in>
      <header className="resident-topbar">
        <a href="#home">
          <BrandLogo
            size={32}
            caption={t("Кабинет сотрудника", "Қызметкер кабинеті")}
          />
        </a>
        <a
          className="resident-account"
          href="#profile"
          aria-label={t("Открыть профиль", "Профильді ашу")}
        >
          <span>{name}</span>
          <span className="resident-avatar">
            {name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join(
              "",
            )}
          </span>
        </a>
      </header>
      <nav
        className="resident-nav"
        aria-label={t("Основная навигация", "Негізгі мәзір")}
      >
        {menu.map(([key, ru, kk, Icon]) => (
          <a
            key={key}
            href={"#" + key}
            aria-current={active === key ? "page" : undefined}
          >
            <span className="resident-nav-icon">
              <Icon size={20} aria-hidden="true" />
              {key === "notices" && unread.length > 0 && (
                <span className="resident-unread-dot" />
              )}
            </span>
            <span>{t(ru, kk)}</span>
          </a>
        ))}
      </nav>
      <Suspense fallback={<LoadingPlaceholder label={t("Загрузка", "Жүктелуде")} />}>
      {section === "home"
        ? (
          <main className="resident-home">
            <h1>{t("Кабинет сотрудника", "Қызметкер кабинеті")}</h1>
            <section className="resident-hero">
              <h2>{t("Активные записи", "Белсенді жазбалар")}</h2>
              <div className="resident-metrics">
                {kinds.map((key) => (
                  <a href={"#" + key} key={key}>
                    <strong>{metrics[key] ?? "—"}</strong>
                    <span>{label(key)}</span>
                  </a>
                ))}
              </div>
            </section>
            <section className="resident-home-sections">
              <h2>{t("Разделы", "Бөлімдер")}</h2>
              {kinds.map((key) => (
                <Shortcut
                  key={key}
                  path={key}
                  label={label(key)}
                  icon={queues[key][3]}
                />
              ))}
            </section>
          </main>
        )
        : (
          <main className="worker-stack">
            {kind
              ? (id
                ? (
                  <RecordView
                    key={route}
                    kind={kind}
                    id={id}
                    lang={lang}
                    expire={expire}
                    changed={() => reload((value) => value + 1)}
                  />
                )
                : (
                  <Queue storage={storage}
                    key={kind}
                    kind={kind}
                    label={label(kind)}
                    lang={lang}
                    refresh={revision}
                    archive={archive}
                    setArchive={setArchive}
                    cache={queuePages.current}
                    filter={filters[kind] ?? ""}
                    filterChanged={(value) =>
                      setFilters((old) => ({ ...old, [kind]: value }))}
                    expire={expire}
                  />
                ))
              : section === "profile"
              ? (
                <>
                  <h1>{t("Профиль", "Профиль")}</h1>
                  <section>
                    <strong>{name}</strong>
                    {me.assigned_roles.length > 0 && (
                      <p className="worker-profile-row">
                        <ShieldCheck size={16} role="img" aria-label={t("Роли", "Рөлдер")} />
                        <span>{me.assigned_roles.map(role => roles[role as keyof typeof roles] ?? role).join(", ")}</span>
                      </p>
                    )}
                    <label>
                      <span className="worker-profile-row">
                        <Languages size={16} aria-hidden="true" />
                        {t("Язык приложения", "Қолданба тілі")}
                      </span>
                      <WorkerSelect
                        value={lang}
                        onChange={(event) =>
                          setLang(event.target.value === "kk" ? "kk" : "ru")}
                      >
                        <option value="ru">Русский</option>
                        <option value="kk">Қазақша</option>
                      </WorkerSelect>
                    </label>
                  </section>
                  <Shortcut
                    path="help"
                    label={t("Справка", "Анықтама")}
                    icon={MessagesSquare}
                  />
                  {exitError && <p role="alert">{exitError}</p>}
                  <Button variant="outline" disabled={leaving} onClick={exit}>
                    {t("Выйти из приложения", "Қолданбадан шығу")}
                  </Button>
                </>
              )
              : section === "help"
              ? (
                <>
                  <BackLink href="#profile">{t("Профиль", "Профиль")}</BackLink>
                  <h1>{t("Справка", "Анықтама")}</h1>
                  <p>
                    {t(
                      "Откройте назначенную заявку или задание. Уведомления ведут к соответствующей карточке.",
                      "Тағайындалған өтінімді немесе тапсырманы ашыңыз. Хабарламалар тиісті жазбаны ашады.",
                    )}
                  </p>
                </>
              )
              : section === "notices"
              ? (
                <>
                  <h1>{t("Уведомления", "Хабарламалар")}</h1>
                  {noticeError
                    ? (
                      <>
                        <p role="alert">{noticeError}</p>
                        <Button onClick={() => reload((value) => value + 1)}>
                          {t("Повторить", "Қайталау")}
                        </Button>
                      </>
                    )
                    : !eligibleNotices
                    ? (
                      <LoadingPlaceholder
                        label={t(
                          "Загрузка уведомлений",
                          "Хабарламалар жүктелуде",
                        )}
                      />
                    )
                    : eligibleNotices.length === 0
                    ? <p>{t("Пока нет уведомлений", "Хабарламалар әлі жоқ")}</p>
                    : (
                      <>
                        <Button
                          variant="outline"
                          disabled={!unread.length}
                          onClick={() =>
                            mark(eligibleNotices.map((item) => item.id))}
                        >
                          {t("Прочитать все", "Барлығын оқу")}
                        </Button>
                        {eligibleNotices.map((item) => (
                          <a
                            className="resident-record"
                            key={item.id}
                            href={`#${item.section}/${item.target}`}
                            onClick={() => mark([item.id])}
                          >
                            <strong>
                              {label(item.section)} · {item.number}
                            </strong>
                            <time>{dateText(item.created_at, lang)}</time>
                            {!read.includes(item.id) && (
                              <Badge variant="success-light">
                                {t("Новое", "Жаңа")}
                              </Badge>
                            )}
                          </a>
                        ))}
                      </>
                    )}
                </>
              )
              : <Unavailable lang={lang} />}
          </main>
        )}
      </Suspense>
    </div>
  );
}

function Unavailable({ lang }: { lang: Lang }) {
  return (
    <>
      <h1>{langText(lang, "Запись недоступна", "Жазба қолжетімсіз")}</h1>
      <BackLink href="#home">{langText(lang, "На главную", "Басты бетке")}</BackLink>
    </>
  );
}

function Queue({
  storage,
  kind,
  label,
  lang,
  filter,
  filterChanged,
  refresh,
  archive,
  setArchive,
  cache,
  expire,
}: {
  kind: Kind;
  label: string;
  lang: Lang;
  filter: string;
  filterChanged: (value: string) => void;
  refresh: number;
  archive: boolean;
  setArchive: (value: boolean) => void;
  storage: string;
  cache: Map<string, { rows: RecordItem[]; next?: string }>;
  expire: () => void;
}) {
  const query = kind === "requests" ? filter.trim() : "";
  const cacheKey = [kind, archive && kind === "applications", query, refresh]
    .join(":");
  const [rows, setRows] = useState(() => cache.get(cacheKey)?.rows);
  const [error, setError] = useState("");
  const [next, setNext] = useState(() => cache.get(cacheKey)?.next);
  const [retry, setRetry] = useState(0);
  const [more, setMore] = useState(false);
  const stored = useRef<RecordItem[]>(rows ?? []);
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const path = (cursor?: string) =>
    endpoints[kind] +
    (kind === "applications"
      ? `?page=${cursor ?? 0}&archive=${archive}`
      : kind === "requests"
      ? "?" + new URLSearchParams({ search: query, cursor: cursor ?? "" })
      : "");

  function receive(data: Page, page?: string) {
    stored.current = page ? [...stored.current, ...data.items] : data.items;
    setRows(stored.current);
    const nextPage = data.has_more
      ? String(Number(page ?? 0) + 1)
      : data.next_cursor ?? undefined;
    setNext(nextPage);
    if (cache.size > 15) cache.clear();
    cache.set(cacheKey, { rows: stored.current, next: nextPage });
    setError("");
  }
  useEffect(() => {
    const cached = cache.get(cacheKey);
    if (cached && !retry) {
      setRows(cached.rows);
      stored.current = cached.rows;
      setNext(cached.next);
      setError("");
      return;
    }
    setRows(undefined);
    setNext(undefined);
    const control = new AbortController();
    const timer = setTimeout(() => {
      void api<Page>(path(), { signal: control.signal }).then((data) =>
        receive(data)
      ).catch((error) => {
        if (control.signal.aborted) return;
        if (blocked(error)) expire();
        setError(apiError(error));
      });
    }, query ? 250 : 0);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [cacheKey, retry]);
  function loadMore() {
    if (!next || more) return;
    setMore(true);
    void api<Page>(path(next)).then((data) => receive(data, next)).catch(
      (error) => setError(apiError(error)),
    ).finally(() => setMore(false));
  }
  const visible = rows?.filter((row) =>
    kind === "requests" ||
    [row.number, title(row, lang)].some((value) =>
      value?.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
    )
  );
  return (
    <>
      <RecordList section={kind} heading={label} archive={archive} changeArchive={setArchive}
        rows={visible} search={filter} setSearch={filterChanged} lang={lang} storage={storage} next={next} />
      {error && (
        <>
          <p role="alert">{error}</p>
          <Button
            variant="outline"
            onClick={() => setRetry((value) => value + 1)}
          >
            {t("Повторить", "Қайталау")}
          </Button>
        </>
      )}
      {!rows && !error && (
        <LoadingPlaceholder label={t("Загрузка списка", "Тізім жүктелуде")} />
      )}
      {next && (
        <Button variant="outline" disabled={more} onClick={loadMore}>
          {t("Загрузить ещё", "Тағы жүктеу")}
        </Button>
      )}
    </>
  );
}

type Application = Parameters<typeof ApplicationDetails>[0]["card"];
type Task = Parameters<typeof TaskDetails>[0]["card"];
type RequestCard = Parameters<typeof RequestDetails>[0]["card"];
function RecordView(
  { kind, id, lang, changed, expire }: {
    kind: Kind;
    id: string;
    lang: Lang;
    changed: () => void;
    expire: () => void;
  },
) {
  const [record, setRecord] = useState<Application | Task | RequestCard>();
  const [failure, setFailure] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [version, setVersion] = useState(0);
  const mounted = useRef(true);
  useEffect(() => () => {
    mounted.current = false;
  }, []);
  const path = endpoints[kind] + "/" + id;
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  useEffect(() => {
    if (!uuid.test(id)) return;
    const control = new AbortController();
    void api<Application | Task | RequestCard>(path, { signal: control.signal })
      .then(setRecord).catch((error) => {
        if (!control.signal.aborted) {
          if (blocked(error)) expire();
          setFailure(error);
        }
      });
    return () => control.abort();
  }, [path, retry]);
  if (
    !uuid.test(id) ||
    failure instanceof ApiError && [403, 404].includes(failure.status) &&
      !record
  ) return <Unavailable lang={lang} />;
  function run(action: () => Promise<unknown>) {
    if (busy) return;
    setFailure(undefined);
    setBusy(true);
    void action().then(async () => {
      if (!mounted.current) return;
      const updated = await api<Application | Task | RequestCard>(path);
      if (!mounted.current) return;
      setRecord(updated);
      setVersion((value) => value + 1);
      changed();
    }).catch((error) => {
      if (!mounted.current) return;
      if (blocked(error)) {
        expire();
        return;
      }
      setFailure(error);
      if (error instanceof ApiError && error.status === 409) {
        setRetry((value) => value + 1);
      }
    }).finally(() => {
      if (mounted.current) setBusy(false);
    });
  }
  return (
    <>
      <BackLink href={"#" + kind}>{t("К списку", "Тізімге")}</BackLink>
      {failure !== undefined && (
        <Alert variant="destructive">
          <AlertDescription>
            {apiError(failure)} {!record && (
              <Button
                variant="outline"
                onClick={() => {
                  setFailure(undefined);
                  setRetry((value) => value + 1);
                }}
              >
                {t("Повторить", "Қайталау")}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!record
        ? failure === undefined && (
          <LoadingPlaceholder
            label={t("Загрузка карточки", "Жазба жүктелуде")}
          />
        )
        : (
          <>
            {kind === "applications"
              ? (
                <ApplicationDetails
                  key={version}
                  card={record as Application}
                  lang={lang}
                  run={run}
                  busy={busy}
                />
              )
              : kind === "tasks"
              ? (
                <TaskDetails
                  key={version}
                  card={record as Task}
                  lang={lang}
                  run={run}
                  busy={busy}
                />
              )
              : (
                <RequestDetails
                  key={version}
                  card={record as RequestCard}
                  lang={lang}
                  run={run}
                  busy={busy}
                />
              )}
          </>
        )}
    </>
  );
}
