import { useEffect, useState } from "react";
import { Alert, AlertDescription, Button, LoadingPlaceholder } from "@munar/ui";
import { ApiClientError, apiFetch } from "./api";
import { AlertHistory } from "./alert-history";

type Lang = "ru" | "kk";
type Publication = {
  id: string; title: string; kind: string; state: string; body: string;
  planned_start: string | null; planned_end: string | null; restored_at: string | null;
};
type Incident = {
  id: string; title: string; state: string; public_text: string | null;
  forecast?: string; next_update_at?: string | null;
  scope?: { building_id: string; zone: string; service: string; recovered_at: string | null }[];
};
type Target = { id: string; kind: "incident" | "outage"; title: string };
const base = "/v1/resident/community";

export function ResidentAlerts({ lang }: { lang: Lang }) {
  const kk = lang === "kk";
  const [items, setItems] = useState<Target[]>();
  const [selected, setSelected] = useState<Target>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void Promise.all([
      apiFetch<{ items: Publication[] }>(base + "/outages"),
      apiFetch<{ items: Incident[] }>(base + "/incidents"),
    ]).then(([publications, incidents]) => {
      if (!current) return;
      setItems([
        ...incidents.items.filter(item => item.public_text).map(item => ({ id: item.id, title: item.title, kind: "incident" as const })),
        ...publications.items.filter(item => item.kind === "outage" && item.state === "published")
          .map(item => ({ id: item.id, title: item.title, kind: "outage" as const })),
      ]);
    }).catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [attempt]);

  if (selected) return <ResidentAlertCard key={`${selected.kind}:${selected.id}`} target={selected} lang={lang} onBack={() => setSelected(undefined)} />;
  return <main>
    <h1>{kk ? "Ескертулер" : "Оповещения"}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{kk ? "Ескертулер жүктелмеді." : "Не удалось загрузить оповещения."}</AlertDescription></Alert>}
    {error && <Button variant="outline" onClick={() => { setError(false); setAttempt(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {!items && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка оповещений"} />}
    {items?.length === 0 && <p>{kk ? "Қолжетімді ескертулер әзірге жоқ." : "Доступных оповещений пока нет."}</p>}
    {items && <ul>{items.map(item => <li key={`${item.kind}:${item.id}`}>
      <Button className="resident-wrap-button" variant="outline" onClick={() => setSelected(item)}>{item.title}</Button>
    </li>)}</ul>}
  </main>;
}

export function ResidentAlertCard({ target, lang, onBack }: {
  target: Pick<Target, "id" | "kind">; lang: Lang; onBack: () => void;
}) {
  const kk = lang === "kk";
  const [data, setData] = useState<Incident | Publication>();
  const [error, setError] = useState<"load" | "unavailable">();
  const [attempt, setAttempt] = useState(0);
  const { id, kind } = target;
  const resource = kind === "incident" ? "incidents" : "publications";
  const path = `${base}/${resource}/${encodeURIComponent(id)}`;
  useEffect(() => {
    let current = true;
    void apiFetch<Incident | Publication>(path).then(item => {
      if (!current) return;
      const visible = "kind" in item ? item.kind === "outage" && item.state === "published" : !!item.public_text;
      if (visible) setData(item);
      else setError("unavailable");
    }).catch(error => {
      if (current) setError(error instanceof ApiClientError && [403, 404].includes(error.status) ? "unavailable" : "load");
    });
    return () => { current = false; };
  }, [path, attempt]);

  const date = (value: string) => new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    timeZone: "Asia/Almaty", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value));
  return <main>
    <Button variant="outline" onClick={onBack}>{kk ? "Ескертулерге оралу" : "К списку оповещений"}</Button>
    {error && <Alert variant="destructive"><AlertDescription>{error === "unavailable"
      ? (kk ? "Ескерту қолжетімсіз." : "Оповещение недоступно.")
      : (kk ? "Ескерту жүктелмеді." : "Не удалось загрузить оповещение.")}</AlertDescription></Alert>}
    {error === "load" && <Button variant="outline" onClick={() => { setError(undefined); setAttempt(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {!data && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка оповещения"} />}
    {data && <>
      <h1>{data.title}</h1>
      {"kind" in data ? <>
        <p>{data.body}</p>
        {data.planned_start && data.planned_end && <p>{kk ? "Жоспарланған уақыт" : "Плановый интервал"} · {date(data.planned_start)} — {date(data.planned_end)}</p>}
        <p>{data.restored_at
          ? `${kk ? "Қалпына келтіру расталды" : "Восстановление подтверждено"} · ${date(data.restored_at)}`
          : (kk ? "Қалпына келтіру әлі расталмады." : "Восстановление пока не подтверждено.")}</p>
      </> : <>
        <p>{data.public_text}</p>
        {data.state === "completed"
          ? <p>{kk ? "Қалпына келтіру расталды." : "Восстановление подтверждено."}</p>
          : <p>{data.forecast ? `${kk ? "Болжам" : "Прогноз"} · ${data.forecast}`
            : (kk ? "Қалпына келтіру мерзімі нақтылануда." : "Срок восстановления уточняется.")}</p>}
        {data.next_update_at && <p>{kk ? "Келесі ақпарат" : "Следующее обновление"} · {date(data.next_update_at)}</p>}
        {data.scope?.some(area => area.recovered_at && area.zone) && <>
          <h2>{kk ? "Қалпына келтірілген аймақтар" : "Восстановленные зоны"}</h2>
          <ul>{data.scope.flatMap((area, index) => area.recovered_at && area.zone
            ? [<li key={`${area.building_id}:${index}`}>{area.zone} · {date(area.recovered_at)}</li>] : [])}</ul>
        </>}
      </>}
      <AlertHistory key={path} path={`${path}/updates`} lang={lang} />
    </>}
  </main>;
}
