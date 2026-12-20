import { isAllowedFileUrl } from "./file-url";
import { Alert, AlertDescription, Button, Card, CardContent, LoadingPlaceholder, SavedMediaGallery } from "@munar/ui";
import { ChevronRight, Clock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./api";
import type { Lang } from "./premises-model";
import { ResidentBack, ResidentHeading } from "./presentation";
import { residentDate } from "./record-date";

const base = "/v1/resident/community/publications";
interface Summary { id: string; title: string; body: string }
interface Publication extends Summary {
  kind: string;
  published_at?: string;
  planned_start?: string;
  planned_end?: string;
  restored_at?: string;
  files?: { id: string; filename: string; mime?: string }[];
  financial_version_id?: string;
  financial_versions?: {
    id: string; period_from: string; period_to: string; correction_note?: string;
    documents: { title: string; mime?: string; attachment_id: string; signed_attachment_id?: string }[];
  }[];
}

const kinds: Record<string, [string, string]> = {
  announcement: ["Объявление", "Хабарландыру"],
  outage: ["Плановое отключение", "Жоспарлы өшіру"],
  work_report: ["Отчёт о работе", "Атқарылған жұмыс туралы есеп"],
  financial_report: ["Финансовый отчёт", "Қаржылық есеп"],
};

function PublicationDetail({ card, kk }: { card: Publication; kk: boolean }) {
  const resolveUrl = useCallback(async (id: string) => {
    const { url } = await apiFetch<{ url: string }>(`${base}/${card.id}/files/${id}/url`);
    if (!isAllowedFileUrl(url)) throw new Error("Invalid file URL");
    return url;
  }, [card.id]);
  const report = card.financial_versions?.find(version => version.id === card.financial_version_id);
  const files = report ? report.documents.map(doc => ({
    id: doc.signed_attachment_id ?? doc.attachment_id, filename: doc.title, mime: doc.mime,
  })) : card.files ?? [];
  return <>
    <ResidentHeading title={card.title} description={kinds[card.kind]?.[kk ? 1 : 0]} />
    {card.published_at && <p className="resident-record-time"><Clock size={16} aria-hidden="true" />
      <time dateTime={card.published_at}>{residentDate(card.published_at, kk)}</time></p>}
    <Card><CardContent className="resident-detail-content">
      <h2>{kk ? "Сипаттама" : "Описание"}</h2>
      {report?.period_from && <p>{kk ? "Есепті кезең" : "Отчётный период"} · {report.period_from} — {report.period_to}</p>}
      {card.planned_start && <p>{kk ? "Басталуы" : "Начало"} · {residentDate(card.planned_start, kk)}</p>}
      {card.planned_end && <p>{kk ? "Аяқталуы" : "Окончание"} · {residentDate(card.planned_end, kk)}</p>}
      {card.restored_at && <p>{kk ? "Қалпына келтірілді" : "Восстановлено"} · {residentDate(card.restored_at, kk)}</p>}
      {card.body && <p className="resident-pre-wrap">{card.body}</p>}
      {report?.correction_note && <p className="resident-pre-wrap">{report.correction_note}</p>}
      <SavedMediaGallery fullscreen files={files} kk={kk} resolveUrl={resolveUrl} />
    </CardContent></Card>
  </>;
}

export function ResidentPublications({ route, lang }: { route: string; lang: Lang }) {
  const kk = lang === "kk";
  const list = route === "#publications";
  const id = route.match(/^#(?:community\/)?publications\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)?.[1];
  const endpoint = list ? base : id ? base + "/" + id : null;
  const [data, setData] = useState<{ items: Summary[] } | Publication>();
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    if (!endpoint) return;
    let active = true;
    void apiFetch<{ items: Summary[] } | Publication>(endpoint)
      .then(value => { if (active) setData(value); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [endpoint, revision]);
  const back = list ? "#/" : route.startsWith("#community/") ? "#notices" : "#publications";
  let content;
  if (failed || !endpoint) {
    content = <Alert variant="destructive"><AlertDescription>
      {kk ? "Жарияланымдарды жүктеу мүмкін болмады." : "Не удалось загрузить публикации."}
      {endpoint && <Button variant="outline" onClick={() => { setFailed(false); retry(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    </AlertDescription></Alert>;
  } else if (!data) {
    content = <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка публикаций"} />;
  } else if (!("items" in data)) {
    content = <PublicationDetail card={data} kk={kk} />;
  } else if (!data.items.length) {
    content = <p>{kk ? "Әзірге жарияланымдар жоқ." : "Публикаций пока нет."}</p>;
  } else {
    content = <ul>{data.items.map(item => <li key={item.id}>
        <a className="resident-record" href={"#publications/" + item.id}>
          <h2>{item.title}</h2>
          {item.body && <p className="line-clamp-3">{item.body}</p>}
          <ChevronRight className="resident-record-arrow" size={19} aria-hidden="true" />
        </a>
      </li>)}</ul>;
  }
  return <main className={list ? undefined : "resident-detail"}>
    <ResidentBack lang={lang} href={back} />
    {list && <ResidentHeading title={kk ? "Жарияланымдар" : "Публикации"} />}
    {content}
  </main>;
}
