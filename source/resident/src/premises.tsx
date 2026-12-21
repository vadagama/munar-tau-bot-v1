import { ResidentBack, ResidentHeading, ResidentLink } from "./presentation";
import { Alert, AlertDescription, Badge, Button, Card, CardContent } from "@munar/ui";
import { Building2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiClientError } from "./api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { ADD_PREMISES_ROUTE } from "../../core/src/bot/resident-card-route";
import { PremisesApplication } from "./premises-application";
import { label, premiseLabels, roleLabels, stateLabels } from "../../core/src/locales/registry";

import { address, path, premisesAccessRoute, premisesCards, type Lang, type Overview } from "./premises-model";

export function ResidentPremises({ lang }: { lang: Lang }) {
  const kk = lang === "kk";
  const [route, setRoute] = useState(() => window.location.hash);
  useEffect(() => {
    const update = () => setRoute(window.location.hash);
    window.addEventListener("popstate", update);
    window.addEventListener("hashchange", update);
    return () => { window.removeEventListener("popstate", update); window.removeEventListener("hashchange", update); };
  }, []);
  function open(segment: string) {
    const hash = `#premises/${segment}`;
    window.history.pushState({ residentPremises: true }, "", hash);
    setRoute(hash);
  }
  function close() {
    if (window.history.state?.residentPremises) window.history.back();
    else {
      window.history.replaceState(null, "", "#premises");
      setRoute("#premises");
    }
    void refresh();
  }
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const revision = useRef(0);
  async function refresh() {
    const current = ++revision.current;
    try {
      const result = await apiFetch<Overview>(path);
      if (revision.current === current) { setOverview(result); setError(false); }
    } catch (e) {
      if (revision.current !== current) return;
      if (e instanceof ApiClientError && [401, 403].includes(e.status)) setOverview(null);
      setError(true);
    }
  }
  useEffect(() => {
    heading.current?.focus();
    void refresh();
    return () => { revision.current++; };
  }, []);
  usePageRefresh(refresh, route === "#premises");
  const editId = route.match(/^#premises\/applications\/([a-f0-9-]+)$/i)?.[1];
  if (route === ADD_PREMISES_ROUTE || editId) {
    return <PremisesApplication key={route} lang={lang} id={editId} onClose={close} />;
  }
  const cards = overview ? premisesCards(overview) : [];
  const roomId = route.match(/^#premises\/rooms\/([a-f0-9-]+)$/i)?.[1];
  const selected = cards.find(({ item }) => item.premises_id === roomId);
  const confirmed = kk ? "Расталды" : "Подтверждено";
  const date = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    dateStyle: "medium", timeZone: "Asia/Almaty",
  });
  return <main>
    {roomId ? <ResidentBack lang={lang} onClick={close} /> : <ResidentBack lang={lang} href="#profile" />}
    {roomId ? <ResidentHeading title={selected ? address(selected.item, lang) : (kk ? "Үй-жай" : "Помещение")} />
      : <div className="resident-page-heading">
        <div><h1 ref={heading} tabIndex={-1}>{kk ? "Менің үй-жайларым" : "Мои помещения"}</h1>
          <p>{kk ? "Расталған үй-жайлар және тексерістегі өтінімдер" : "Подтверждённые помещения и анкеты на проверке"}</p></div>
        <Button onClick={() => open("add")}><Plus size={17} aria-hidden="true" />{kk ? "Үй-жай қосу" : "Добавить помещение"}</Button>
      </div>}
    {error && <Alert variant="destructive"><AlertDescription>
      {kk ? "Деректерді жүктеу мүмкін болмады. Қайта көріңіз." : "Не удалось загрузить данные. Повторите попытку."}
    </AlertDescription></Alert>}
    {!error && !overview && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
    {roomId ? (selected ? <Card><CardContent className="resident-detail-content">
      <h2>{label(premiseLabels, selected.item.kind, lang)}</h2>
      <p>{label(roleLabels, selected.item.role, lang)} · {selected.application ? label(stateLabels, selected.application.state, lang) : confirmed}</p>
      {selected.application && <>
        {selected.application.role !== selected.item.role && <p>{kk ? "Сауалнамадағы рөл" : "Роль в анкете"} · {label(roleLabels, selected.application.role, lang)}</p>}
        <time dateTime={selected.application.updated_at}>{date.format(new Date(selected.application.updated_at))}</time>
        {selected.application.decided_reason && <p>{selected.application.decided_reason}</p>}
        {selected.application.can_edit && <Button variant="outline" onClick={() => open(`applications/${selected.application!.id}`)}>
          {kk ? "Сауалнаманы түзету" : "Исправить анкету"}</Button>}
      </>}
      {overview?.premises.some(item => item.premises_id === roomId && item.role === "owner") &&
        <Button asChild variant="outline"><a href={premisesAccessRoute}>{kk ? "Қолжетімділік және шақырулар" : "Доступы и приглашения"}</a></Button>}
    </CardContent></Card> : overview && <p>{kk ? "Үй-жай қолжетімсіз." : "Помещение недоступно."}</p>) : <>
      {overview && cards.length === 0 && <p>{kk ? "Үй-жайлар әзірге жоқ." : "У вас пока нет помещений."}</p>}
      {cards.length > 0 && <ul>{cards.map(({ item, application }) => <li key={item.premises_id}>
        <ResidentLink href={`#premises/rooms/${item.premises_id}`} icon={Building2} title={address(item, lang)}
          detail={`${label(premiseLabels, item.kind, lang)} · ${label(roleLabels, item.role, lang)}`}
          badge={<Badge variant={application && application.state !== "approved" ? "secondary" : "success-light"}>
            {application ? label(stateLabels, application.state, lang) : confirmed}
          </Badge>} onClick={event => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            event.preventDefault(); open(`rooms/${item.premises_id}`);
          } }} />
      </li>)}</ul>}
    </>}
  </main>;
}
