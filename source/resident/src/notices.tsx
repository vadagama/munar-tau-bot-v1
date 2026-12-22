import { Bell } from "lucide-react";
import { ResidentHeading, ResidentLink } from "./presentation";
import { Alert, AlertDescription, Badge, Button, LoadingPlaceholder } from "@munar/ui";
import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import { communityLabels, type CommunityKind } from "./community-labels";
import type { Lang } from "./premises-model";

interface Notice {
  id: string;
  object_id: string;
  kind: "request" | "application" | CommunityKind;
  number: string | null;
  created_at: string;
}

const readKey = "resident-read-notifications";

export function useResidentNotices(enabled: boolean) {
  const [notices, setNotices] = useState<Notice[]>();
  const [error, setError] = useState(false);
  const [revision, retry] = useState(0);
  const [read, setRead] = useState<ReadonlySet<string>>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(readKey) ?? "[]");
      return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
    } catch { return new Set(); }
  });
  useEffect(() => {
    let current = true;
    if (!enabled) { setNotices(undefined); setError(false); return; }
    void apiFetch<{ items: Notice[] }>("/v1/resident/notifications")
      .then(value => { if (current) { setNotices(value.items); setError(false); } })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [enabled, revision]);

  function markRead(ids: string[]) {
    const next = new Set([...read, ...ids].slice(-250));
    setRead(next);
    try { localStorage.setItem(readKey, JSON.stringify([...next])); } catch { /* Session state still marks the notice as read. */ }
  }

  return { notices, error, read, markRead, unread: notices?.filter(item => !read.has(item.id)).length ?? 0,
    reload() { setError(false); retry(value => value + 1); } };
}

export function ResidentNotices({ lang, feed }: { lang: Lang; feed: ReturnType<typeof useResidentNotices> }) {
  const { notices, error, read, markRead, unread, reload } = feed;
  const kk = lang === "kk";
  const date = new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty" });
  return <main><ResidentHeading title={kk ? "Хабарламалар" : "Уведомления"}
    action={notices && notices.length > 0 && <Button variant="outline" disabled={!unread}
      onClick={() => markRead(notices.map(item => item.id))}>{kk ? "Барлығын оқу" : "Прочитать все"}</Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{kk ? "Хабарламаларды жүктеу мүмкін болмады." : "Не удалось загрузить уведомления."}
      <Button variant="outline" onClick={reload}>{kk ? "Қайталау" : "Повторить"}</Button>
    </AlertDescription></Alert>}
    {!notices && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка уведомлений"} />}
    {notices?.length === 0 && <p>{kk ? "Хабарламалар жоқ." : "Пока нет уведомлений."}</p>}
    {notices && notices.length > 0 && <ul>{notices.map(item => <li key={item.id}>
      <ResidentLink href={`#${item.kind === "request" ? "requests" : item.kind === "application" ? "applications" : `community/${item.kind}`}/${item.object_id}`}
        icon={Bell} onClick={() => markRead([item.id])}
        badge={!read.has(item.id) && <Badge variant="success-light">{kk ? "Жаңа" : "Новое"}</Badge>} title={item.kind === "request" ? (kk ? "Өтініш бойынша жаңарту" : "Обновление по обращению")
          : item.kind === "application" ? (kk ? "Қызмет өтінімі бойынша жаңарту" : "Обновление по заявке")
          : communityLabels[item.kind]?.[kk ? 1 : 0]}
        detail={<>{item.number && `${item.number} · `}<time dateTime={item.created_at}>{date.format(new Date(item.created_at))}</time></>} />
    </li>)}</ul>}
  </main>;
}
