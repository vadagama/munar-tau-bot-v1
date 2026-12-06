import { Alert, AlertDescription, Button, Card, CardContent } from "@munar/ui";
import { useEffect, useRef, useState } from "react";
import { apiFetch, ApiClientError } from "../../admin/src/lib/api";
import { usePageRefresh } from "../../admin/src/lib/use-page-refresh";
import { PremisesAccesses } from "./premises-accesses";
import { PremisesApplication } from "./premises-application";
import { label, roleLabels, stateLabels } from "../../core/src/locales/registry";

import { address, path, type Lang, type Overview } from "./premises-model";

export function ResidentPremises({ lang, onAcceptInvite }: { lang: Lang; onAcceptInvite: () => void }) {
  const kk = lang === "kk";
  const [route, setRoute] = useState(() => window.location.hash);
  useEffect(() => {
    const update = () => setRoute(window.location.hash);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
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
  const date = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    dateStyle: "medium", timeZone: "Asia/Almaty",
  });
  return <main>
    <h1 ref={heading} tabIndex={-1}>{kk ? "Менің үй-жайларым" : "Мои помещения"}</h1>
    <div className="actions">
      <Button onClick={() => open("add")}>{kk ? "Үй-жай қосу" : "Добавить помещение"}</Button>
      {overview?.premises.some(room => room.role === "owner") && <Button variant="outline" onClick={() => open("accesses")}>
        {kk ? "Қолжетімділік" : "Доступы"}
      </Button>}
      <Button variant="outline" onClick={onAcceptInvite}>{kk ? "Шақыруды қабылдау" : "Принять приглашение"}</Button>
      <Button variant="outline" onClick={() => void refresh()}>{kk ? "Жаңарту" : "Обновить"}</Button>
    </div>
    {error && <Alert variant="destructive"><AlertDescription>
      {kk ? "Деректерді жүктеу мүмкін болмады. Қайта көріңіз." : "Не удалось загрузить данные. Повторите попытку."}
    </AlertDescription></Alert>}
    {!error && !overview && <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>}
    {overview && <>
      {!overview.premises.length && <p>{kk ? "Расталған үй-жайлар әзірге жоқ." : "Подтверждённых помещений пока нет."}</p>}
      {overview.premises.length > 0 && <ul>{overview.premises.map(item => <li key={item.id}>
        <Card><CardContent><strong>{address(item, lang)}</strong><div>{label(roleLabels, item.role, lang)}</div></CardContent></Card>
      </li>)}</ul>}
      <h2>{kk ? "Үй-жай сауалнамалары" : "Анкеты помещений"}</h2>
      {!overview.applications.length && <p>{kk ? "Үй-жай сауалнамалары әзірге жоқ." : "Анкет помещений пока нет."}</p>}
      {overview.applications.length > 0 && <ul>{overview.applications.map(item => <li key={item.id}>
        <Card><CardContent>
          <strong>{address(item, lang)}</strong>
          <div>{label(roleLabels, item.role, lang)} · {label(stateLabels, item.state, lang)}</div>
          <time dateTime={item.updated_at}>{date.format(new Date(item.updated_at))}</time>
          {item.decided_reason && <p>{item.decided_reason}</p>}
          {item.can_edit && <div><Button variant="outline" onClick={() => open(`applications/${item.id}`)}>
            {kk ? "Сауалнаманы түзету" : "Исправить анкету"}
          </Button></div>}
        </CardContent></Card>
      </li>)}</ul>}
    </>}
  </main>;
}
