import { Alert, AlertDescription, Button, Card, CardContent, LoadingPlaceholder } from "@munar/ui";
import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import { communityLabels, type CommunityKind } from "./community";
import type { Lang } from "./premises-model";

interface Notice {
  id: string;
  object_id: string;
  kind: "request" | "application" | CommunityKind;
  number: string | null;
  created_at: string;
}

export function ResidentNotices({ lang }: { lang: Lang }) {
  const [notices, setNotices] = useState<Notice[]>();
  const [error, setError] = useState(false);
  const [revision, retry] = useState(0);
  const kk = lang === "kk";
  const date = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty" });
  useEffect(() => {
    let current = true;
    void apiFetch<{ items: Notice[] }>("/v1/resident/notifications").then(value => { if (current) setNotices(value.items); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [revision]);
  return <main><h1>{kk ? "Хабарламалар" : "Уведомления"}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{kk ? "Хабарламаларды жүктеу мүмкін болмады." : "Не удалось загрузить уведомления."}
      <Button variant="outline" onClick={() => { setError(false); retry(value => value + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>
    </AlertDescription></Alert>}
    {!notices && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка уведомлений"} />}
    {notices?.length === 0 && <p>{kk ? "Хабарламалар жоқ." : "Пока нет уведомлений."}</p>}
    <ul>{notices?.map(item => <li key={item.id}><Card><CardContent>
      <a href={`#${item.kind === "request" ? "requests" : item.kind === "application" ? "applications" : `community/${item.kind}`}/${item.object_id}`}>
        {item.kind === "request" ? (kk ? "Өтініш бойынша жаңарту" : "Обновление по обращению")
          : item.kind === "application" ? (kk ? "Қызмет өтінімі бойынша жаңарту" : "Обновление по заявке")
          : communityLabels[item.kind]?.[kk ? 1 : 0]} {item.number}
      </a>
      <p><time dateTime={item.created_at}>{date.format(new Date(item.created_at))}</time></p>
    </CardContent></Card></li>)}</ul>
  </main>;
}
