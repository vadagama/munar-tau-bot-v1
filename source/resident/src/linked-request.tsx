import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, Button, LoadingPlaceholder, Textarea } from "@munar/ui";
import { ApiClientError, apiFetch } from "./api";
import { ResidentRequestCard, type ResidentRequest } from "./request-view";

type Action = "answer_clarification" | "confirm_result" | "return_result";
type Card = ResidentRequest & {
  version: number;
  can_act_as_author: boolean;
  messages: { id: string; text: string; channel: string }[];
  confirmation: { version: number; payload: { summary?: string } | null } | null;
};

export function LinkedRequest({ id, lang, onBack }: { id: string; lang: "ru" | "kk"; onBack: () => void }) {
  const [item, setItem] = useState<Card>();
  const [error, setError] = useState<"unavailable" | "load" | "save" | "stale">();
  const [attempt, setAttempt] = useState(0);
  const [action, setAction] = useState<Action>();
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const operation = useRef<{ scope: string; key: string } | null>(null);
  const sending = useRef(false);
  const kk = lang === "kk";
  const path = `/v1/requests/${encodeURIComponent(id)}`;
  useEffect(() => {
    let current = true;
    void apiFetch<Card>(path).then(result => {
      if (current) setItem(result);
    }).catch(failure => {
      if (current) setError(failure instanceof ApiClientError && [403, 404].includes(failure.status) ? "unavailable" : "load");
    });
    return () => { current = false; };
  }, [path, attempt]);

  async function submit() {
    if (!item || !action || sending.current || (action !== "confirm_result" && !answer.trim())) return;
    const scope = JSON.stringify([item.version, action, answer.trim()]);
    if (operation.current?.scope !== scope) operation.current = { scope, key: crypto.randomUUID() };
    sending.current = true;
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      await apiFetch(`${path}/transitions`, {
        method: "POST", idempotencyKey: operation.current.key,
        body: {
          action, expected_version: item.version,
          ...(action === "return_result" && { reason: answer.trim() }),
          payload: action === "answer_clarification" ? { answer: answer.trim(), source: "web" }
            : { confirmation_version: item.confirmation?.version },
        },
      });
      setItem(undefined);
      setAction(undefined);
      setAnswer("");
      setSaved(true);
      operation.current = null;
      setAttempt(value => value + 1);
    } catch (failure) {
      if (failure instanceof ApiClientError && ["CONCURRENT_MODIFICATION", "INVALID_TRANSITION", "NOT_FOUND", "FORBIDDEN"].includes(failure.code)) {
        setItem(undefined);
        setAction(undefined);
        setError("stale");
        setAttempt(value => value + 1);
      } else setError("save");
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  const labels = {
    answer_clarification: kk ? "Нақтылауға жауап беру" : "Ответить на уточнение",
    confirm_result: kk ? "Нәтижені растау" : "Подтвердить результат",
    return_result: kk ? "Пысықтауға қайтару" : "Вернуть на доработку",
  };
  const errors = {
    unavailable: kk ? "Өтініш қолжетімсіз." : "Обращение недоступно.",
    load: kk ? "Өтініш жүктелмеді." : "Не удалось загрузить обращение.",
    save: kk ? "Жауап сақталмады. Қайталап көріңіз." : "Не удалось сохранить ответ. Попробуйте ещё раз.",
    stale: kk ? "Өтініш күйі өзгерді." : "Состояние обращения изменилось.",
  };
  const result = item?.state === "awaiting_confirmation" ? item.confirmation : null;
  const lastMessage = item?.state === "need_clarification"
    ? item.messages.filter(message => message.channel === "resident").at(-1) : undefined;

  return <main>
    <Button variant="outline" onClick={onBack}>{kk ? "Өтініштер тізіміне" : "К списку обращений"}</Button>
    <h1>{kk ? "Өтініш" : "Обращение"}</h1>
    {error && <Alert variant="destructive"><AlertDescription>{errors[error]}</AlertDescription></Alert>}
    {saved && <p role="status">{kk ? "Әрекет сақталды." : "Действие сохранено."}</p>}
    {error === "load" && <Button variant="outline" onClick={() => { setError(undefined); setAttempt(n => n + 1); }}>{kk ? "Қайталау" : "Повторить"}</Button>}
    {!item && (!error || error === "stale") && <LoadingPlaceholder label={kk ? "Жүктелуде" : "Загрузка обращения"} />}
    {item && <>
      <ResidentRequestCard item={item} kk={kk} />
      {lastMessage && <p className="whitespace-pre-wrap">{lastMessage.text}</p>}
      {result?.payload?.summary && <p className="whitespace-pre-wrap">{result.payload.summary}</p>}
      {item.can_act_as_author && !action && <div className="actions">
        {item.state === "need_clarification" && <Button onClick={() => setAction("answer_clarification")}>{labels.answer_clarification}</Button>}
        {result && <>
          <Button onClick={() => setAction("confirm_result")}>{labels.confirm_result}</Button>
          <Button variant="outline" onClick={() => setAction("return_result")}>{labels.return_result}</Button>
        </>}
      </div>}
      {action && <form className="resident-app-stack" onSubmit={event => { event.preventDefault(); void submit(); }}>
        {action !== "confirm_result" && <label>{action === "return_result"
          ? (kk ? "Себебі" : "Причина возврата") : (kk ? "Жауабыңыз" : "Ваш ответ")}
          <Textarea value={answer} onChange={event => setAnswer(event.target.value)} disabled={busy} maxLength={10000} required />
        </label>}
        <div className="actions">
          <Button type="submit" disabled={busy || (action !== "confirm_result" && !answer.trim())}>{labels[action]}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setAction(undefined); setAnswer(""); }}>{kk ? "Бас тарту" : "Отмена"}</Button>
        </div>
      </form>}
    </>}
  </main>;
}
