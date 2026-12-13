import "@munar/ui/theme.css";
import "./styles.css";
import { Bell, Building2, ClipboardList, House, Plus, TicketCheck, UserRound, CircleHelp, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrandLogo } from "../admin/src/components/brand-logo";
import { AddPlace, Bind, Demo, Invite, Join, Places, ProfilePage, Register, Settings } from "./account";
import { ApplicationCard, ApplicationForm, Applications, NewApplication } from "./applications";
import { CommunityContent, Initiatives, Notices, Poll } from "./community";
import { Requests, RequestCard, RequestForm } from "./requests";
import { applicationArchive, readWorkspace, saveWorkspace, seed, ticketArchive, type Workspace } from "./model";
import { Badge, Button, Empty, LinkButton, Page, Panel, Row, type Update } from "./ui";

const nav = [
  { url: "/", ru: "Главная", kk: "Басты бет", icon: House },
  { url: "/applications", ru: "Заявки", kk: "Қызметтер", icon: TicketCheck },
  { url: "/requests", ru: "Обращения", kk: "Өтініштер", icon: ClipboardList },
  { url: "/notices", ru: "Уведомления", kk: "Хабарламалар", icon: Bell },
  { url: "/profile", ru: "Профиль", kk: "Профиль", icon: UserRound },
];
const shortcuts = [
  { url: "/applications", ru: "Мои заявки", kk: "Менің өтінімдерім", detail: "Проезд, постоянные пропуска и клининг", detailKk: "Кіру, тұрақты рұқсаттар және тазалау", icon: TicketCheck },
  { url: "/requests", ru: "Мои обращения", kk: "Менің өтініштерім", detail: "Статусы, переписка и результаты", detailKk: "Күйлер, хабарлар, нәтижелер", icon: ClipboardList },
  { url: "/places", ru: "Мои помещения и доступы", kk: "Менің үй-жайларым және рұқсаттар", detail: "Квартиры, парковки и кладовки", detailKk: "Пәтерлер, тұрақтар және қоймалар", icon: Building2 },
];

function Dashboard({ workspace }: { workspace: Workspace }) {
  const lang = workspace.language;
  const kk = lang === "kk";
  const active = workspace.profile?.status === "active";
  const counts = [
    { to: "/requests", value: workspace.tickets.filter(ticket => !ticketArchive(ticket) && ticket.state !== "draft").length, label: kk ? "Өтініштер" : "Обращения" },
    { to: "/applications", value: workspace.applications.filter(app => !applicationArchive(app) && app.state !== "draft").length, label: kk ? "Рұқсат өтінімдері" : "Заявки" },
    { to: "/places", value: workspace.places.filter(place => place.state === "active").length, label: kk ? "Үй-жайлар" : "Помещения" },
  ];
  return <>
    <Page title={kk ? "Тұрғын кабинеті" : "Кабинет жителя"}
      detail={workspace.profile?.name ?? (kk ? "Мүлік иелері бірлестігі" : "ОСИ ЖК «Мунар Тау»")}
      action={<Badge variant="outline">{kk ? "Демо режимі" : "Демо-режим"}</Badge>} />
    <div className="home-layout stack">
      {active ? <section className="hero">
        <div className="hero-copy"><h2>{kk ? "Белсенді өтініштер" : "Активные обращения и заявки"}</h2>
        <div className="metrics">{counts.map(item => <a href={`#${item.to}`} key={item.to}><strong>{item.value}</strong><span>{item.label}</span></a>)}</div>
        <div className="actions hero-actions">
          <LinkButton primary to="/request/new"><Plus size={18} /> {kk ? "Өтініш" : "Обращение"}</LinkButton>
          <LinkButton primary to="/application/new"><Plus size={18} /> {kk ? "Рұқсат өтінімі" : "Заявка"}</LinkButton>
        </div></div>
      </section> : <Panel title={kk ? "Тіркелу" : "Регистрация"}>
        <p>{kk ? "Кабинетті пайдалану үшін МИБ сауалнамаңызды растауы керек." : "Для доступа к кабинету ОСИ должна подтвердить вашу анкету."}</p>
        <LinkButton primary to={workspace.profile ? "/profile" : "/register"}>{workspace.profile ? kk ? "Сауалнама күйі" : "Статус анкеты" : kk ? "Тіркелу" : "Зарегистрироваться"}</LinkButton>
      </Panel>}
      {active && <section className="stack" aria-labelledby="services"><h2 id="services">{kk ? "Қызметтер" : "Разделы"}</h2>
        <div className="services">{shortcuts.map(({ url, icon: Icon, detail, detailKk, ...label }) =>
          <Row key={url} to={url} icon={<Icon size={20} />} title={label[lang]} meta={kk ? detailKk : detail} />)}</div>
      </section>}
    <aside className="stack">
      <Row to="/help" icon={<CircleHelp size={19} />} title={kk ? "Анықтама" : "Справка"} />
      <section className="warning"><TriangleAlert size={21} /><div><strong>{kk ? "Шұғыл жағдай" : "Экстренная ситуация"}</strong>
        <p>{kk ? "Өмірге тікелей қауіп төнсе, " : "При непосредственной угрозе жизни звоните "}<a href="tel:112">112</a>.</p></div></section>
    </aside></div>
  </>;
}

function Help({ language }: { language: Workspace["language"] }) {
  const kk = language === "kk";
  return <><Page title={kk ? "Анықтама" : "Справка"} back="/" />
    <Panel title={kk ? "Жаңа өтініш" : "Как обратиться в ОСИ"}>
      <p>{kk ? "Өтініш түрін, орнын таңдаңыз және мәселені сипаттаңыз. Файл тіркеп, жобаны сақтаңыз. Жіберілген өтініштің күйін «Менің өтініштерім» бөлімінде қараңыз." :
        "Выберите вид обращения и место, опишите ситуацию и приложите материалы. После отправки черновика в ОСИ откройте карточку в разделе «Мои обращения», чтобы следить за статусом и перепиской."}</p>
    </Panel><Panel title={kk ? "Үй-жайлар және рұқсаттар" : "Помещения и доступы"}>
      <p>{kk ? "Үй-жайды қосуға өтінім беріңіз. Расталған үй-жай иесі тұрғынды шақырып, рұқсат бере алады." :
        "Подайте анкету помещения через «Добавить помещение». Собственник подтверждённого помещения может пригласить жильца и предоставить доступ."}</p>
    </Panel><Panel title={kk ? "Қызметтер" : "Заявки"}>
      <p>{kk ? "«Қызметтер» бөлімінде тазалауға, шлагбаум ашуға немесе тұрақты рұқсат алуға өтінім беріңіз. Кіреберіске рұқсат алу үшін фотосурет қажет." :
        "В разделе «Заявки» можно заказать уборку, запросить открытие шлагбаума или постоянный доступ. Для пропуска в подъезд нужна фотография получателя."}</p>
    </Panel><Panel title={kk ? "Хабарламалар" : "Уведомления"}>
      <p>{kk ? "Хабарламадан оқиға карточкасын ашыңыз. Тілді және алу тәсілін «Баптаулар» бөлімінде таңдаңыз." :
        "Откройте уведомление, чтобы перейти к обращению, документу, опросу или другой карточке. Язык и способ доставки выбираются в настройках."}</p>
    </Panel><Panel title={kk ? "Шұғыл жағдай" : "Экстренная ситуация"}>
      <p>{kk ? "Өмірге тікелей қауіп төнсе, " : "При непосредственной угрозе жизни звоните "}<a href="tel:112">112</a>.</p>
    </Panel></>;
}

function routePage(path: string, workspace: Workspace, update: Update, signOut: () => void) {
  const [, page, id, sub] = path.split("/");
  if (!page) return <Dashboard workspace={workspace} />;
  if (page === "profile") return <ProfilePage workspace={workspace} update={update} signOut={signOut} />;
  if (page === "register") return <Register workspace={workspace} update={update} />;
  if (page === "help") return <Help language={workspace.language} />;
  if (page === "demo") return <Demo workspace={workspace} update={update} />;
  if (page === "join" && id) return <Join id={id} workspace={workspace} update={update} />;
  if (workspace.profile?.status !== "active") return <><Page title="Подтвердите профиль" back="/" />
    <Panel><p>ОСИ должна подтвердить анкету, чтобы открыть этот раздел.</p><LinkButton primary to={workspace.profile ? "/profile" : "/register"}>{workspace.profile ? "Статус анкеты" : "Регистрация"}</LinkButton></Panel></>;
  if (page === "requests") return <Requests workspace={workspace} />;
  if (page === "request") {
    const ticket = workspace.tickets.find(item => item.id === id);
    if (id === "new" || (sub === "edit" && ticket?.state === "draft")) return <RequestForm ticket={ticket} workspace={workspace} update={update} />;
    if (ticket) return <RequestCard ticket={ticket} workspace={workspace} update={update} />;
  }
  if (page === "applications") return <Applications workspace={workspace} />;
  if (page === "application") {
    const app = workspace.applications.find(item => item.id === id);
    if (id === "new") return <NewApplication kindId={sub} workspace={workspace} update={update} />;
    if (sub === "edit" && app?.state === "draft") return <ApplicationForm app={app} kind={app.kind} workspace={workspace} update={update} />;
    if (app) return <ApplicationCard app={app} workspace={workspace} update={update} />;
  }
  if (page === "places" || page === "accesses") {
    if (id === "add") return <AddPlace workspace={workspace} update={update} />;
    if (id === "view") {
      const place = workspace.places.find(item => item.id === sub);
      if (place) return <><Page title={place.label} back="/places" /><Panel title={place.kind}>
        <p>{place.role} · {place.state === "active" ? "Подтверждено" : "Анкета на проверке"}</p>
        {place.state === "active" && <LinkButton to="/accesses">Доступы жильцов</LinkButton>}
      </Panel></>;
    } else return <Places workspace={workspace} update={update} />;
  }
  if (page === "invite") return <Invite workspace={workspace} update={update} />;
  if (page === "bind") return <Bind workspace={workspace} update={update} />;
  if (page === "settings") return <Settings workspace={workspace} update={update} />;
  if (page === "notices") return <Notices workspace={workspace} update={update} />;
  if (page === "poll") return <Poll workspace={workspace} update={update} />;
  if (page === "initiatives") return <Initiatives route={id} workspace={workspace} update={update} />;
  if (["publication", "financial", "incident", "plans", "document"].includes(page)) return <CommunityContent page={page} />;
  return <><Page title="Страница недоступна" back="/" /><Empty>Проверьте ссылку или откройте нужный раздел из кабинета.</Empty></>;
}

const sessionKey = "munar-resident-prototype-signed-out";
function readSignedOut() {
  try { return localStorage.getItem(sessionKey) === "1"; } catch { return false; }
}
const getPath = () => location.hash.slice(1) || "/";
function App() {
  const [path, setPath] = useState(getPath);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const latest = useRef<Workspace | null>(null);
  const [feedback, setFeedback] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [signedOut, setSignedOut] = useState(readSignedOut);
  const main = useRef<HTMLElement>(null);
  const ready = workspace !== null;
  useEffect(() => {
    readWorkspace().then(data => { latest.current = data; setWorkspace(data); }).catch(() => {
      const data = seed(); latest.current = data; setWorkspace(data); setStorageError(true);
    });
    const sync = () => setPath(getPath());
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    const accesses = path === "/accesses" ? main.current?.querySelector<HTMLElement>("#resident-accesses") : null;
    if (accesses) {
      accesses.focus({ preventScroll: true });
      accesses.scrollIntoView({ block: "start" });
      return;
    }
    window.scrollTo(0, 0);
    main.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [path, ready, signedOut]);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 3300);
    return () => clearTimeout(timer);
  }, [feedback]);
  const update: Update = (transform, message) => {
    if (!latest.current) return;
    const next = transform(latest.current);
    latest.current = next;
    setWorkspace(next);
    if (message) setFeedback("");
    void saveWorkspace(next).then(() => {
      setStorageError(false);
      if (message && latest.current === next) setFeedback(message);
    }).catch(() => setStorageError(true));
  };
  function session(next: boolean) {
    try { localStorage.setItem(sessionKey, next ? "1" : "0"); } catch { /* Current session remains interactive. */ }
    if (next) location.hash = "/";
    setSignedOut(next);
  }
  if (signedOut) return <div className="resident-surface"><main className="signed-out" ref={main}>
    <BrandLogo size={36} caption="Кабинет жителя" /><Page title="Вы вышли из приложения" />
    <Button onClick={() => session(false)}>Войти в демо-режим</Button>
  </main></div>;
  const lang = workspace?.language ?? "ru";
  const active = workspace?.profile?.status === "active";
  const selected = path.startsWith("/application") ? "/applications" : path.startsWith("/request") ? "/requests"
    : /^\/(profile|settings|register|demo|places|invite|join|bind|accesses)/.test(path) ? "/profile"
    : /^\/(notices|publication|financial|incident|plans|document|poll|initiatives)/.test(path) ? "/notices" : "/";
  const unread = workspace?.notices.filter(item => !item.read).length ?? 0;
  return <div className="resident-surface" lang={lang}>
    <header className="topbar"><div className="top-inner">
      <a className="brand" href="#/"><BrandLogo size={32} caption={lang === "kk" ? "Тұрғын кабинеті" : "Кабинет жителя"} /></a>
      <a className="account" href="#/profile" aria-label="Профиль"><span className="account-name">{workspace?.profile?.name ?? "Профиль"}</span>
        <span className="avatar">{workspace?.profile?.name.split(/\s+/).slice(0, 2).map(word => word[0]).join("") || <UserRound size={19} />}</span></a>
    </div></header>
    <nav className="navigation" aria-label={lang === "kk" ? "Негізгі мәзір" : "Основная навигация"}><div className="nav-inner">
      {nav.filter(item => active || ["/", "/profile"].includes(item.url)).map(({ url, icon: Icon, ...labels }) =>
        <a href={`#${url}`} key={url} aria-current={selected === url ? "page" : undefined}><span className="nav-icon"><Icon size={21} />
          {url === "/notices" && unread > 0 && <span className="unread" aria-label="Есть новые уведомления" />}</span><span>{labels[lang]}</span></a>)}
    </div></nav>
    <main className="screen" ref={main}>
      {storageError && <p className="warning" role="alert">Хранилище браузера недоступно. Изменения могут пропасть после перезагрузки.</p>}
      {workspace ? <div className="route" key={path}>{routePage(path, workspace, update, () => session(true))}</div> : <p role="status">Загружаем кабинет…</p>}
    </main>
    <div className="toast-region" role="status" aria-live="polite">{feedback && <div className="toast">{feedback}</div>}</div>
  </div>;
}
createRoot(document.getElementById("root")!).render(<App />);
