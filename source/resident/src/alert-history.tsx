import { useEffect, useState } from "react";
import { Alert, AlertDescription, Button, LoadingPlaceholder } from "@munar/ui";
import { ApiClientError, apiFetch } from "./api";
import type { PublicAlertUpdate } from "../../core/src/domains/incidents/public-updates";

type HistoryPage = { items: PublicAlertUpdate[]; next_cursor: string | null };

const labels: Record<PublicAlertUpdate["kind"], [string, string]> = {
  planned: ["Плановое отключение", "Жоспарлы ажырату"],
  plan_updated: ["План обновлён", "Жоспар жаңартылды"],
  incident_update: ["Обновление по аварии", "Апат туралы жаңа ақпарат"],
  partial_recovery: ["Частичное восстановление", "Ішінара қалпына келтіру"],
  recovered: ["Восстановление подтверждено", "Қалпына келтіру расталды"],
  notice: ["Оповещение", "Ескерту"],
};

export function AlertHistory({ path, lang }: { path: string; lang: "ru" | "kk" }) {
  const kk = lang === "kk";
  const [page, setPage] = useState<HistoryPage>();
  const [error, setError] = useState<"load" | "unavailable">();
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void apiFetch<HistoryPage>(path, { query: { cursor: cursor ?? undefined } }).then(next => {
      if (!current) return;
      setPage(previous => ({ ...next, items: [...(cursor ? previous?.items ?? [] : []), ...next.items] }));
      setError(undefined);
    }).catch(error => {
      if (!current) return;
      const unavailable = error instanceof ApiClientError && [403, 404].includes(error.status);
      if (unavailable) setPage(undefined);
      setError(unavailable ? "unavailable" : "load");
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [path, cursor, attempt]);

  const format = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    timeZone: "Asia/Almaty", dateStyle: "medium", timeStyle: "short",
  });
  return <section aria-labelledby="resident-alert-history">
    <h2 id="resident-alert-history">{kk ? "Жарияланған жаңартулар" : "Опубликованные обновления"}</h2>
    {error && <Alert variant="destructive"><AlertDescription>{error === "unavailable"
      ? (kk ? "Жаңартулар қолжетімсіз." : "Обновления недоступны.")
      : (kk ? "Жаңартулар жүктелмеді." : "Не удалось загрузить обновления.")}</AlertDescription></Alert>}
    {error === "load" && <Button variant="outline" disabled={loading} onClick={() => {
      setLoading(true);
      setAttempt(n => n + 1);
    }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {!page && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обновлений"} />}
    {page?.items.length === 0 && !page.next_cursor && <p>{kk ? "Жаңартулар әзірге жоқ." : "Опубликованных обновлений пока нет."}</p>}
    {page && <ol className="resident-alert-timeline">{page.items.map(update => {
      const metadata = [
        [kk ? "Үйлер" : "Дома", update.buildings],
        [kk ? "Жоспарланған уақыт" : "Плановый интервал", update.planned_interval],
        [kk ? "Болжам" : "Прогноз", update.forecast],
        [kk ? "Келесі ақпарат" : "Следующее обновление", update.next_update],
        [kk ? "Расталған аймақтар" : "Подтверждённые зоны", update.areas],
        [kk ? "Нақты уақыт" : "Фактическое время", update.restored_at],
      ];
      return <li key={update.id}>
        <time dateTime={String(update.published_at)}>{format.format(new Date(update.published_at))}</time>
        <h3>{labels[update.kind][kk ? 1 : 0]}</h3>
        {update.title && <p><strong>{update.title}</strong></p>}
        {update.summary && <p>{update.summary}</p>}
        {metadata.some(([, value]) => value) && <dl>
          {metadata.filter(([, value]) => value).map(([label, value]) => <div key={label}>
            <dt>{label}</dt><dd>{value}</dd>
          </div>)}
        </dl>}
      </li>;
    })}</ol>}
    {page?.next_cursor && !error && <Button variant="outline" disabled={loading} onClick={() => {
      setLoading(true);
      setCursor(page.next_cursor);
    }}>{kk ? "Бұрынғы жаңартулар" : "Более ранние обновления"}</Button>}
  </section>;
}
