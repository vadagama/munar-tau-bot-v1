import { Alert, AlertDescription, Button, Card, CardContent } from "@munar/ui";
import { ArrowLeft, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiClientError } from "./api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { PremisesAccesses } from "./premises-accesses";
import { PremisesApplication } from "./premises-application";
import { label, roleLabels, stateLabels } from "../../core/src/locales/registry";

import { address, path, premisesCards, type Lang, type Overview } from "./premises-model";

export function ResidentPremises({ lang, onAcceptInvite }: { lang: Lang; onAcceptInvite: () => void }) {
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
  const reviewId = route.match(/^#premises\/reviews\/([a-f0-9-]+)$/i)?.[1];
  if (route === "#premises/accesses" || reviewId) {
    return <PremisesAccesses key={route} lang={lang} onClose={close} reviewId={reviewId}
      openReview={id => open(`reviews/${id}`)} />;
  }
  const editId = route.match(/^#premises\/applications\/([a-f0-9-]+)$/i)?.[1];
  if (route === "#premises/add" || editId) {
    return <PremisesApplication key={route} lang={lang} id={editId} onClose={close} />;
  }
  const cards = overview ? premisesCards(overview) : [];
  const date = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    dateStyle: "medium", timeZone: "Asia/Almaty",
  });
  return <main>
    <a className="resident-back" href="#profile"><ArrowLeft size={18} aria-hidden="true" />{kk ? "Артқа" : "Назад"}</a>
    <div className="resident-page-heading">
      <div>
        <h1 ref={heading} tabIndex={-1}>{kk ? "Менің үй-жайларым" : "Мои помещения"}</h1>
        <p>{kk ? "Расталған үй-жайлар және тексерістегі өтінімдер" : "Подтверждённые помещения и анкеты на проверке"}</p>
      </div>
      <Button onClick={() => open("add")}><Plus size={17} aria-hidden="true" />{kk ? "Үй-жай қосу" : "Добавить помещение"}</Button>
    </div>
    {error && <Alert variant="destructive"><AlertDescription>
      {kk ? "Деректерді жүктеу мүмкін болмады. Қайта көріңіз." : "Не удалось загрузить данные. Повторите попытку."}
    </AlertDescription></Alert>}
    {!error && !overview && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
    {overview && cards.length === 0 && <p>{kk ? "Үй-жайлар әзірге жоқ." : "У вас пока нет помещений."}</p>}
    {cards.length > 0 && <ul>{cards.map(({ item, application }) => <li key={item.premises_id}>
      <Card><CardContent>
        <strong>{address(item, lang)}</strong>
        <div>
          {label(roleLabels, item.role, lang)}
          {application && <> · {label(stateLabels, application.state, lang)}</>}
        </div>
        {application && <>
          {application.role !== item.role && <p>{kk ? "Сауалнамадағы рөл" : "Роль в анкете"} · {label(roleLabels, application.role, lang)}</p>}
          <time dateTime={application.updated_at}>{date.format(new Date(application.updated_at))}</time>
          {application.decided_reason && <p>{application.decided_reason}</p>}
          {application.can_edit && <div><Button variant="outline" onClick={() => open(`applications/${application.id}`)}>
            {kk ? "Сауалнаманы түзету" : "Исправить анкету"}
          </Button></div>}
        </>}
      </CardContent></Card>
    </li>)}</ul>}
    {overview?.premises.some(room => room.role === "owner") &&
      <PremisesAccesses embedded lang={lang} onClose={close} openReview={id => open(`reviews/${id}`)} />}
    <div className="actions"><Button variant="outline" onClick={onAcceptInvite}>{kk ? "Шақыруды қабылдау" : "Принять приглашение"}</Button></div>
  </main>;
}
