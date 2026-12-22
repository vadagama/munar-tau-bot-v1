import { isAllowedFileUrl } from "./file-url";
import { ResidentBack } from "./presentation";
import { Alert, AlertDescription, Button, Card, CardContent, LoadingPlaceholder } from "@munar/ui";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";
import type { Lang } from "./premises-model";
import { residentDate } from "./record-date";

export const communityLabels = {
  publications: ["Публикация", "Жарияланым"],
  documents: ["Документ", "Құжат"],
  polls: ["Опрос", "Сауалнама"],
  initiatives: ["Инициатива", "Бастама"],
  incidents: ["Инцидент", "Оқиға"],
} as const;
export type CommunityKind = keyof typeof communityLabels;

interface CardData {
  title?: string;
  question?: string;
  body?: string;
  public_text?: string;
  forecast?: string;
  location_text?: string;
  document_number?: string;
  document_date?: string;
  published_version_id?: string;
  versions?: { id: string; attachment_id?: string; signed_attachment_id?: string }[];
  files?: { id: string; filename: string }[];
  closes_at?: string;
  can_answer?: boolean;
  deadline_passed?: boolean;
  options?: { key: string; label: string }[];
  own_answer?: { option_key: string; version: number };
}

export function ResidentCommunityCard({ route, lang }: { route: string; lang: Lang }) {
  const kk = lang === "kk";
  const [, section, id] = route.split("/");
  const kind = section && Object.hasOwn(communityLabels, section) ? section as CommunityKind : undefined;
  const endpoint = kind && id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
    ? `/v1/resident/community/${kind}/${id}` : null;
  const [card, setCard] = useState<CardData>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [revision, refresh] = useState(0);
  const voteKey = useRef({ value: "", fingerprint: "" });
  useEffect(() => {
    if (!endpoint) return;
    let current = true;
    void apiFetch<CardData>(endpoint).then(value => {
      if (current) { setCard(value); setChoice(value.own_answer?.option_key ?? ""); }
    }).catch((cause: Error) => { if (current) setError(cause.message); });
    return () => { current = false; };
  }, [endpoint, revision]);

  async function file(path: string) {
    setBusy(true); setError(""); setFileUrl("");
    try {
      const { url } = await apiFetch<{ url: string }>(path);
      if (!isAllowedFileUrl(url)) throw new Error(kk ? "Файл қолжетімсіз" : "Файл недоступен");
      setFileUrl(url);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  async function vote() {
    if (busy || !choice || !endpoint) return;
    setBusy(true); setError("");
    try {
      const body = { option_key: choice, expected_version: card?.own_answer?.version ?? 0 };
      const fingerprint = JSON.stringify(body);
      if (voteKey.current.fingerprint !== fingerprint) voteKey.current = { fingerprint, value: crypto.randomUUID() };
      await apiFetch(endpoint + "/answer", { method: "POST", body, idempotencyKey: voteKey.current.value });
      refresh(value => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }

  const heading = kind ? communityLabels[kind][kk ? 1 : 0] : "Карточка";
  const version = card?.versions?.find(item => item.id === card.published_version_id) ?? card?.versions?.[0];
  const documentFile = version?.signed_attachment_id ?? version?.attachment_id;
  return <main>
    <ResidentBack lang={lang} href="#notices" />
    <h1>{card?.title ?? card?.question ?? heading}</h1>
    {(!endpoint || error) && <Alert variant="destructive"><AlertDescription>{error || (kk ? "Карточка қолжетімсіз." : "Карточка недоступна.")}</AlertDescription></Alert>}
    {endpoint && !error && !card && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка карточки"} />}
    {card && <Card><CardContent className="resident-detail-content">
      {(card.body || card.public_text) && <p className="resident-pre-wrap">{card.body ?? card.public_text}</p>}
      {card.forecast && <p>{card.forecast}</p>}
      {card.location_text && <p>{card.location_text}</p>}
      {card.document_number && <p>{card.document_number}</p>}
      {card.document_date && <time dateTime={card.document_date}>{card.document_date}</time>}
      {documentFile && <Button variant="outline" disabled={busy} onClick={() => void file(`/v1/files/${documentFile}/url`)}>
        {kk ? "Құжатты жүктеу" : "Загрузить документ"}</Button>}
      {card.files?.map(item => <Button key={item.id} variant="outline" disabled={busy} onClick={() => void file(`${endpoint}/files/${item.id}/url`)}>{item.filename}</Button>)}
      {fileUrl && <a href={fileUrl} target="_blank" rel="noopener noreferrer">{kk ? "Файлды ашу" : "Открыть файл"}</a>}
      {card.closes_at && <p>{kk ? "Аяқталу уақыты" : "Опрос до"} <time dateTime={card.closes_at}>{residentDate(card.closes_at, kk)}</time></p>}
      {card.options && (card.can_answer && !card.deadline_passed
        ? <form className="resident-detail-content" onSubmit={event => { event.preventDefault(); void vote(); }}>
          <fieldset className="resident-detail-content" disabled={busy}>
            <legend>{kk ? "Жауапты таңдаңыз" : "Выберите ответ"}</legend>
            {card.options.map(item => <label key={item.key}><input type="radio" name="resident-poll" checked={choice === item.key}
              onChange={() => setChoice(item.key)} /> {item.label}</label>)}
          </fieldset>
          <Button disabled={!choice || busy || choice === card.own_answer?.option_key}>{kk ? "Дауысты сақтау" : "Сохранить голос"}</Button>
        </form>
        : <ul>{card.options.map(item => <li key={item.key}>{item.label}{item.key === card.own_answer?.option_key && (kk ? " · Сіздің жауабыңыз" : " · Ваш ответ")}</li>)}</ul>)}
    </CardContent></Card>}
  </main>;
}
