import { Alert, AlertDescription, Button, LoadingPlaceholder } from "@munar/ui";
import { ArrowLeft, ArrowRight, ArrowUpRight, Files, ChevronRight, ClipboardCheck, DoorOpen, MessagesSquare, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { SectionIcon } from "../components/cabinet-appearance/section-icon";
import { ArticleBody, guideLink, normalize, readTopics, type GuideTopic } from "../components/guide/articles";
import { type MarkerMap } from "../components/guide/photo";
import { apiFetch } from "@munar/client/api";
import { canSeeTasks, useCabinetIdentity } from "../lib/identity";
import { getSupabase } from "@munar/client/supabase";
import "../styles/staff-guide.css";

export function StaffGuidePage() {
  const { identity, roles, isLoading, isError, refreshIdentity } = useCabinetIdentity();
  if (isLoading) return <LoadingPlaceholder />;
  if (isError) return <Alert><AlertDescription>Не удалось проверить доступ.
    <Button variant="outline" onClick={() => void refreshIdentity().catch(() => undefined)}>Повторить</Button>
  </AlertDescription></Alert>;
  if (!canSeeTasks(roles)) return <Alert><AlertDescription>Руководство доступно сотрудникам ОСИ.</AlertDescription></Alert>;
  return <GuideReader key={identity?.id + "/" + (identity?.me.emulation?.session_id ?? "")} />;
}

function Overview({ topics }: { topics: GuideTopic[] }) {
  return <>
    <section className="guide-welcome">
      <h1 tabIndex={-1} className="cabinet-section-title"><SectionIcon section="/guide"/>Руководство</h1>
      <p>Выберите раздел кабинета или найдите действие по названию. На учебных снимках нажимайте подписи, чтобы увидеть нужное поле или кнопку.</p>
      <Link to={guideLink("dashboard")}>С чего начать <ArrowRight size={16}/></Link>
    </section>
    <section><h2>Частые задачи</h2><div className="shortcuts">
      <Link to={guideLink("applications")}><DoorOpen/><strong>Обработать заявку</strong><small>Проезд, пропуска и клининг</small><ArrowUpRight/></Link>
      <Link to={guideLink("task-report")}><ClipboardCheck/><strong>Проверить отчёт</strong><small>Приёмка или доработка</small><ArrowUpRight/></Link>
      <Link to={guideLink("request-walkthrough")}><MessagesSquare/><strong>От обращения до приёмки</strong><small>Все экраны одного дела</small><ArrowUpRight/></Link>
    </div></section>
    <nav aria-label="Темы руководства"><h2>Темы руководства</h2><div className="directory">
      {topics.filter(item => !item.parent).map(topic => <div className="directory-group" key={topic.id}>
        <Link to={guideLink(topic.id)}>{topic.title}<ChevronRight/></Link>
        {topics.filter(item => item.parent === topic.id).map(child => <Link key={child.id} to={guideLink(child.id)}>{child.title}<ChevronRight/></Link>)}
      </div>)}
    </div></nav>
  </>;
}

function GuideReader() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [guide, setGuide] = useState<{ topics: GuideTopic[]; markers: MarkerMap }>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const fail = useCallback((reason: unknown) => {
    setGuide(undefined);
    setError(reason instanceof Error ? reason.message : "Не удалось загрузить руководство");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void apiFetch<{ articles: string; markers: MarkerMap }>("/v1/staff-guide", { signal }).then(data => {
      if (!signal.aborted) setGuide({ topics: readTopics(data.articles), markers: data.markers });
    }).catch(reason => { if (!signal.aborted) fail(reason); });
    const subscription = getSupabase()?.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        controller.abort();
        setGuide(undefined);
        navigate("/login", { replace: true });
      }
    }).data.subscription;
    return () => { controller.abort(); subscription?.unsubscribe(); };
  }, [attempt, fail, navigate]);

  useEffect(() => { setQuery(""); }, [hash]);
  const id = hash.slice(1);
  const topic = guide?.topics.find(item => item.id === id || item.anchors.has(id));
  useEffect(() => {
    if (!guide || !root.current) return;
    const target = id && document.getElementById("guide-" + id);
    if (target) target.scrollIntoView({ block: "start" });
    else window.scrollTo(0, 0);
    root.current.querySelector("h1")?.focus({ preventScroll: true });
  }, [id, guide]);
  if (error) return <Alert><AlertDescription>{error} <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>Повторить</Button></AlertDescription></Alert>;
  if (!guide) return <LoadingPlaceholder />;

  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const parent = topic?.parent && guide.topics.find(item => item.id === topic.parent);
  const index = topic ? guide.topics.indexOf(topic) : -1;
  const next = guide.topics[index + 1];
  const prev = guide.topics[index - 1];
  const matches = searching ? guide.topics.filter(item => words.every(word => item.text.includes(word))) : [];
  return <div ref={root} className="staff-guide" onClick={event => {
    if (event.target instanceof Element && event.target.closest("a") && !event.ctrlKey && !event.metaKey) setQuery("");
  }}>
    <header className="guide-heading">
      <nav className="crumb" aria-label="Путь в руководстве">
        <Link to="/guide"><Files size={17}/> Все темы</Link>{parent && <><ChevronRight/><Link to={guideLink(parent.id)}>{parent.title}</Link></>}
      </nav>
      <label className="guide-search"><Search size={17}/><input type="search" aria-label="Поиск по руководству"
        placeholder="Найти в руководстве" value={query} onChange={event => setQuery(event.target.value)} /></label>
    </header>
    <div className="guide-content">
    {(topic || searching) && <h1 tabIndex={-1}>{searching ? "Результаты поиска" : topic?.title}</h1>}
    {searching ? <section aria-label="Найденные темы">
      <p role="status">{matches.length ? "Найдено тем: " + matches.length : "Ничего не найдено. Попробуйте другое слово."}</p>
      <div className="directory">{matches.map(item => <div className="directory-group" key={item.id}>
        <Link to={guideLink(item.id)}>{item.title}<ChevronRight/></Link></div>)}</div>
    </section> : topic ? <>
      <article key={topic.id}><ArticleBody topic={topic} markers={guide.markers} onError={fail} /></article>
      <nav className="guide-pager" aria-label="Соседние темы">
        <Link to={guideLink(prev?.id)}><ArrowLeft/>{prev?.title ?? "Все темы"}</Link>
        {next && <Link to={guideLink(next.id)}>{next.title}<ArrowRight/></Link>}
      </nav>
    </> : <Overview topics={guide.topics} />}
    </div>
  </div>;
}
