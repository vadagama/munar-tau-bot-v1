import { Button } from "@munar/ui";
import { Bell, Building2, ChevronRight, CircleHelp, ClipboardList, House, Plus, TicketCheck, TriangleAlert, UserRound } from "lucide-react";
import { apiFetch } from "./api";
import { useEffect, useState } from "react";
import type { Lang } from "./premises-model";

export const residentNavigation = [
  { route: "", ru: "Главная", kk: "Басты бет", Icon: House },
  { route: "applications", ru: "Заявки", kk: "Қызметтер", Icon: TicketCheck },
  { route: "requests", ru: "Обращения", kk: "Өтініштер", Icon: ClipboardList },
  { route: "notices", ru: "Уведомления", kk: "Хабарламалар", Icon: Bell },
  { route: "profile", ru: "Профиль", kk: "Профиль", Icon: UserRound },
] as const;

export function ResidentNav({ lang, active, disabled, noticeCount = 0 }: { lang: Lang; active: string; disabled: boolean; noticeCount?: number }) {
  return <nav className="resident-nav" aria-label={lang === "ru" ? "Основная навигация" : "Негізгі мәзір"}>
    {residentNavigation.map(({ route, Icon, ...labels }) => <a key={route}
      href={disabled ? undefined : `#${route || "/"}`} aria-disabled={disabled || undefined} aria-current={route === active ? "page" : undefined}>
      <span className="resident-nav-icon"><Icon size={20} aria-hidden="true" />{route === "notices" && noticeCount > 0 && <span className="resident-unread-dot" />}</span>
      <span>{labels[lang]}</span>
    </a>)}
  </nav>;
}

const overviewLinks = [
  { route: "applications", ru: "Мои заявки", kk: "Менің өтінімдерім", detail: ["Проезд, постоянные пропуска и клининг", "Кіру, тұрақты рұқсаттар және тазалау"], Icon: TicketCheck },
  { route: "requests", ru: "Мои обращения", kk: "Менің өтініштерім", detail: ["Статусы, переписка и результаты", "Күйлер, хабарлар, нәтижелер"], Icon: ClipboardList },
  { route: "premises", ru: "Мои помещения и доступы", kk: "Менің үй-жайларым және рұқсаттар", detail: ["Квартиры, парковки и кладовки", "Пәтерлер, тұрақтар және қоймалар"], Icon: Building2 },
] as const;

export function ResidentHome({ lang, name }: { lang: Lang; name?: string | null }) {
  const kk = lang === "kk";
  const [metrics, setMetrics] = useState<Array<string | null>>([]);
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      apiFetch<{ items: { state: string }[]; next_cursor: string | null }>("/v1/resident/requests")
        .then(result => `${result.items.filter(item => !["draft", "closed", "rejected", "canceled"].includes(item.state)).length}${result.next_cursor ? "+" : ""}`),
      apiFetch<{ items: { state: string }[]; has_more: boolean }>("/v1/resident/access-applications")
        .then(result => `${result.items.filter(item => item.state !== "draft").length}${result.has_more ? "+" : ""}`),
      apiFetch<{ premises: unknown[] }>("/v1/resident/premises").then(result => String(result.premises.length)),
    ]).then(results => { if (active) setMetrics(results.map(result => result.status === "fulfilled" ? result.value : null)); });
    return () => { active = false; };
  }, []);
  return <main className="resident-home">
    <div className="resident-page-heading"><div><h1>{kk ? "Тұрғын кабинеті" : "Кабинет жителя"}</h1>{name && <p>{name}</p>}</div></div>
    <section className="resident-hero">
      <h2>{kk ? "Белсенді өтініштер" : "Активные обращения и заявки"}</h2>
      <div className="resident-metrics">{[
        ["requests", kk ? "Өтініштер" : "Обращения"],
        ["applications", kk ? "Қызметтер" : "Заявки"],
        ["premises", kk ? "Үй-жайлар" : "Помещения"],
      ].map(([route, label], i) => <a href={`#${route}`} key={route}><strong>{metrics[i] ?? "—"}</strong><span>{label}</span></a>)}</div>
      <div className="actions">
        <Button asChild><a href="#requests/new"><Plus size={17} />{kk ? "Өтініш" : "Обращение"}</a></Button>
        <Button asChild><a href="#applications/new"><Plus size={17} />{kk ? "Қызмет" : "Заявка"}</a></Button>
      </div>
    </section>
    <section className="resident-home-sections">
      <h2>{kk ? "Бөлімдер" : "Разделы"}</h2>
      {overviewLinks.map(({ route, Icon, detail, ...labels }) => <a className="resident-shortcut" key={route} href={`#${route}`}>
        <span className="resident-shortcut-icon"><Icon size={20} aria-hidden="true" /></span>
        <span><strong>{labels[lang]}</strong><small>{detail[kk ? 1 : 0]}</small></span>
        <ChevronRight aria-hidden="true" size={17} />
      </a>)}
      <a className="resident-shortcut" href="#help"><span className="resident-shortcut-icon"><CircleHelp size={20} aria-hidden="true" /></span>
        <strong>{kk ? "Анықтама" : "Справка"}</strong><ChevronRight aria-hidden="true" size={17} /></a>
    </section>
    <aside className="resident-emergency"><TriangleAlert size={20} aria-hidden="true" /><div><strong>{kk ? "Шұғыл жағдай" : "Экстренная ситуация"}</strong>
      <p>{kk ? "Өмірге тікелей қауіп төнсе, " : "При непосредственной угрозе жизни звоните "}<a href="tel:112">112</a>.</p></div></aside>
  </main>;
}

export function ResidentHelp({ lang }: { lang: Lang }) {
  const kk = lang === "kk";
  return <main><a href="#/">{kk ? "Артқа" : "Назад"}</a><h1>{kk ? "Анықтама" : "Справка"}</h1>
    <p>{kk ? "Өтініштер бөлімінде мәселені сипаттаңыз. Қызметтер бөлімінде кіруге немесе тазалауға өтінім беріңіз." :
      "В «Обращениях» можно сообщить о проблеме и следить за ответом ОСИ. В «Заявках» доступны проезд, постоянные пропуска и клининг."}</p>
    <p>{kk ? "Өмірге тікелей қауіп төнсе, " : "При непосредственной угрозе жизни звоните "}<a href="tel:112">112</a>.</p></main>;
}

export function ResidentIdentity({ name, active }: { name?: string; active: boolean }) {
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("") ?? "";
  if (!active) return null;
  return <a className="resident-account" href="#profile" aria-label="Профиль">
    {name && <span>{name}</span>}<span className="resident-avatar">{initials || <UserRound size={19} aria-hidden="true" />}</span>
  </a>;
}
