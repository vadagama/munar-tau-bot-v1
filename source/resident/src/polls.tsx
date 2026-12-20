import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, Button, LoadingPlaceholder } from "@munar/ui";
import { ApiClientError, apiFetch } from "./api";

type Lang = "ru" | "kk";
type Option = { key: string; label: string };
type Poll = {
  id: string; question: string; closes_at: string;
  state: "draft" | "open" | "closed" | "canceled";
  deadline_passed: boolean; can_answer: boolean; can_results: boolean;
  cancel_reason: string | null; buildings: { id: string; label: string }[];
  options: Option[];
};
type PollDetail = Poll & { own_answer: { option_key: string; version: number; included: boolean } | null };
type Results = { participants_count: number; distribution: { option_key: string; count: number }[] };

const base = "/v1/resident/community/polls";
const pageSize = 20;

export function ResidentPolls({ lang }: { lang: Lang }) {
  const kk = lang === "kk";
  const [items, setItems] = useState<Poll[]>();
  const [hasMore, setHasMore] = useState(false);
  const [id, setId] = useState<string>();
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    let current = true;
    void apiFetch<{ items: Poll[]; has_more: boolean }>(base, { query: { limit: String(pageSize) } }).then(page => {
      if (!current) return;
      setItems(page.items);
      setOffset(page.items.length);
      setHasMore(page.has_more);
    }).catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [attempt]);

  async function loadMore() {
    if (!items || loadingMore) return;
    setLoadingMore(true);
    setError(false);
    try {
      const page = await apiFetch<{ items: Poll[]; has_more: boolean }>(base, {
        query: { offset: String(offset), limit: String(pageSize) },
      });
      const known = new Set(items.map(item => item.id));
      setItems([...items, ...page.items.filter(item => !known.has(item.id))]);
      setOffset(offset + page.items.length);
      setHasMore(page.has_more);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  if (id) return <ResidentPollCard id={id} lang={lang} onBack={() => setId(undefined)} />;
  return <main>
    <h1>{kk ? "Сауалнамалар" : "Опросы"}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{kk ? "Сауалнамалар жүктелмеді." : "Не удалось загрузить опросы."}</AlertDescription></Alert>}
    {error && !items && <Button variant="outline" onClick={() => { setError(false); setAttempt(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {!items && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка опросов"} />}
    {items?.length === 0 && <p>{kk ? "Қолжетімді сауалнамалар әзірге жоқ." : "Доступных опросов пока нет."}</p>}
    {items && <ul>{items.map(poll => <li key={poll.id}>
      <Button className="resident-wrap-button" variant="outline" onClick={() => setId(poll.id)}>{poll.question}</Button>
    </li>)}</ul>}
    {hasMore && <Button disabled={loadingMore} variant="outline" onClick={() => void loadMore()}>{kk ? "Тағы көрсету" : "Показать ещё"}</Button>}
  </main>;
}

export function ResidentPollCard({ id, lang, onBack }: { id: string; lang: Lang; onBack: () => void }) {
  const kk = lang === "kk";
  const [poll, setPoll] = useState<PollDetail>();
  const [results, setResults] = useState<Results>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<"load" | "unavailable" | "save">();
  const [pending, setPending] = useState<Option>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [stale, setStale] = useState(false);
  const operation = useRef<{ option: string; version: number; key: string } | undefined>(undefined);
  const saving = useRef(false);
  const path = `${base}/${encodeURIComponent(id)}`;

  useEffect(() => {
    let current = true;
    void apiFetch<PollDetail>(path).then(async card => {
      if (!current) return;
      setPoll(card);
      setResults(undefined);
      if (card.state === "closed" && card.can_results) {
        const latest = await apiFetch<Results>(`${path}/results`);
        if (current) setResults(latest);
      }
    }).catch(error => {
      if (!current) return;
      const unavailable = error instanceof ApiClientError && [403, 404].includes(error.status);
      if (unavailable) setPoll(undefined);
      setError(unavailable ? "unavailable" : "load");
    });
    return () => { current = false; };
  }, [path, attempt]);

  async function submit(option: Option) {
    if (!poll?.can_answer || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    setSaved(false);
    setStale(false);
    const version = poll.own_answer?.version ?? 0;
    const previous = operation.current;
    const key = previous?.option === option.key && previous.version === version ? previous.key : crypto.randomUUID();
    operation.current = { option: option.key, version, key };
    try {
      const answer = await apiFetch<NonNullable<PollDetail["own_answer"]>>(`${path}/answer`, {
        method: version ? "PATCH" : "POST", idempotencyKey: key,
        body: { option_key: option.key, expected_version: version },
      });
      setPoll({ ...poll, own_answer: answer });
      setPending(undefined);
      setSaved(true);
      operation.current = undefined;
      setAttempt(n => n + 1);
    } catch (failure) {
      if (failure instanceof ApiClientError &&
        ["CONCURRENT_MODIFICATION", "INVALID_TRANSITION", "NOT_FOUND", "FORBIDDEN"].includes(failure.code)) {
        setPending(undefined);
        setPoll(undefined);
        setStale(true);
        operation.current = undefined;
        setAttempt(n => n + 1);
      } else setError("save");
    } finally {
      setBusy(false);
      saving.current = false;
    }
  }

  const own = poll?.own_answer?.included ? poll.own_answer : null;
  const selectedLabel = poll?.options.find(option => option.key === own?.option_key)?.label;
  const deadline = poll ? new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", {
    timeZone: "Asia/Almaty", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(poll.closes_at)) : "";
  const errors = {
    load: kk ? "Сауалнама жүктелмеді." : "Не удалось загрузить опрос.",
    unavailable: kk ? "Сауалнама қолжетімсіз." : "Опрос недоступен.",
    save: kk ? "Жауап сақталмады. Қайталап көріңіз." : "Не удалось сохранить ответ. Попробуйте ещё раз.",
  };
  return <main>
    <Button variant="outline" onClick={onBack}>{kk ? "Барлық сауалнамалар" : "К списку опросов"}</Button>
    {error && <Alert variant="destructive"><AlertDescription>{errors[error]}</AlertDescription></Alert>}
    {error === "load" && <Button variant="outline" onClick={() => { setError(undefined); setAttempt(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {!poll && !error && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка опроса"} />}
    {poll && <>
      <h1>{poll.question}</h1>
      {stale && <p role="status">{kk ? "Сауалнама күйі жаңартылды." : "Показано актуальное состояние опроса."}</p>}
      <p>{kk ? "Ақпараттық сауалнама" : "Информационный опрос"}</p>
      {!!poll.buildings.length && <p>{poll.buildings.map(building => building.label).join(", ")}</p>}
      <p>{kk ? "Аяқталуы" : "Окончание"} · {deadline} (Алматы)</p>
      {poll.state === "canceled" ? <p>{kk ? "Сауалнама тоқтатылды." : "Опрос отменён."} {poll.cancel_reason}</p> : <>
        {selectedLabel && <p>{kk ? "Жауабыңыз" : "Ваш ответ"} · <strong>{selectedLabel}</strong></p>}
        {saved && <p role="status">{kk ? "Жауап сақталды." : "Ответ сохранён."}</p>}
        {poll.can_answer && (pending ? <div>
          <p>{kk ? "Таңдалған нұсқа" : "Выбранный вариант"} · <strong>{pending.label}</strong></p>
          <div className="actions">
            <Button disabled={busy} onClick={() => void submit(pending)}>{kk ? "Жауапты растау" : "Подтвердить ответ"}</Button>
            <Button disabled={busy} variant="outline" onClick={() => setPending(undefined)}>{kk ? "Бас тарту" : "Отмена"}</Button>
          </div>
        </div> : <ul>{poll.options.map(option => <li key={option.key}>
          <Button className="resident-wrap-button" disabled={busy || own?.option_key === option.key} variant="outline"
            onClick={() => own || option.label.length > 64 ? setPending(option) : void submit(option)}>{option.label}</Button>
        </li>)}</ul>)}
        {poll.state === "open" && poll.deadline_passed && <p>{kk ? "Жауап қабылдау аяқталды. Қорытынды дайындалуда." : "Приём ответов завершён. Итоги формируются."}</p>}
        {poll.state === "open" && !poll.deadline_passed && !poll.can_answer &&
          <p>{kk ? "Қатысу үшін расталған байланыс қажет." : "Для участия нужна действующая подтверждённая связь."}</p>}
        {results && <>
          <h2>{kk ? "Жиынтық қорытынды" : "Сводные итоги"}</h2>
          <p>{kk ? "Жауап бергендер" : "Ответили"} · {results.participants_count}</p>
          <ul>{results.distribution.map(row => <li key={row.option_key}>
            {poll.options.find(option => option.key === row.option_key)?.label ?? row.option_key} · {row.count}
          </li>)}</ul>
        </>}
      </>}
    </>}
  </main>;
}
