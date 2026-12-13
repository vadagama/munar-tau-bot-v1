import { ResidentSelect } from "./presentation";
import { Alert, AlertDescription, Button, Card, CardContent, Textarea } from "@munar/ui";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";
import type { Lang } from "./premises-model";
import { residentDate } from "./record-date";

type Candidate = { person_id: string; full_name: string };
type Participant = { person_id: string; role: string; revoked_at: string | null };
type Visit = { id: string; interval_start: string; interval_end: string; status: string; version: number };

export function RequestAccess({ id, lang, participants, onChanged }: {
  id: string; lang: Lang; participants: Participant[]; onChanged: () => void;
}) {
  const kk = lang === "kk";
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const root = `/v1/requests/${id}`;
  useEffect(() => {
    let current = true;
    void apiFetch<{ items: Candidate[] }>(`${root}/share-candidates`).then(value => {
      if (current) setCandidates(value.items);
    }).catch((cause: Error) => { if (current) setError(cause.message); });
    return () => { current = false; };
  }, [root]);
  const shared = new Set(participants.filter(person => person.role === "participant" && !person.revoked_at).map(person => person.person_id));
  const available = candidates.filter(person => !shared.has(person.person_id));
  async function change(person: string, revoke = false) {
    if (busy || !person) return;
    setBusy(true);
    setError("");
    try {
      if (revoke) await apiFetch(`${root}/participants/${person}`, { method: "DELETE" });
      else await apiFetch(`${root}/participants`, { method: "POST", body: { person_id: person } });
      setSelected("");
      onChanged();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <Card><CardContent className="resident-detail-content">
    <h2>{kk ? "Ортақ қолжетімділік" : "Совместный доступ"}</h2>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {candidates.filter(person => shared.has(person.person_id)).map(person => <div className="actions" key={person.person_id}>
      <strong>{person.full_name}</strong>
      <Button variant="outline" disabled={busy} onClick={() => void change(person.person_id, true)}>{kk ? "Тоқтату" : "Отозвать"}</Button>
    </div>)}
    {available.length > 0 ? <form className="resident-detail-content" onSubmit={event => { event.preventDefault(); void change(selected); }}>
      <label className="grid gap-2">{kk ? "Тұрғын" : "Жилец"}
        <ResidentSelect value={selected} onChange={event => setSelected(event.target.value)} disabled={busy} required>
          <option value="">{kk ? "Таңдаңыз" : "Выберите"}</option>
          {available.map(person => <option value={person.person_id} key={person.person_id}>{person.full_name}</option>)}
        </ResidentSelect>
      </label>
      <Button disabled={busy || !selected}>{kk ? "Қолжетімділік беру" : "Поделиться"}</Button>
    </form> : candidates.length === 0 && !error && <p>{kk ? "Таңдауға болатын тұрғындар жоқ." : "Нет жильцов, которым доступно это обращение."}</p>}
  </CardContent></Card>;
}

export function RequestVisits({ id, lang, actionable }: { id: string; lang: Lang; actionable: boolean }) {
  const kk = lang === "kk";
  const [visits, setVisits] = useState<Visit[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [reporting, setReporting] = useState("");
  const [revision, refresh] = useState(0);
  const key = useRef({ identity: "", value: "" });
  useEffect(() => {
    let active = true;
    void apiFetch<{ items: Visit[] }>(`/v1/requests/${id}/visits`).then(value => {
      if (active) setVisits(value.items);
    }).catch((cause: Error) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [id, revision]);
  async function update(visit: Visit, action: "confirm" | "no_show") {
    if (busy) return;
    setBusy(true);
    setError("");
    const body = { action, version: visit.version, ...(action === "no_show" ? { reason: reason.trim() } : {}) };
    const identity = visit.id + JSON.stringify(body);
    if (key.current.identity !== identity) key.current = { identity, value: crypto.randomUUID() };
    try {
      await apiFetch(`/v1/visits/${visit.id}`, { method: "PATCH", body, idempotencyKey: key.current.value });
      setReason("");
      setReporting("");
      refresh(value => value + 1);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  if (!visits.length && !error) return null;
  const states: Record<string, [string, string]> = { proposed: ["Предложен", "Ұсынылды"], confirmed: ["Подтверждён", "Расталды"], canceled: ["Отменён", "Бас тартылды"] };
  return <Card><CardContent className="resident-detail-content">
    <h2>{kk ? "Келулер" : "Визиты"}</h2>
    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    {visits.map(visit => <article className="resident-message" key={visit.id}>
      <strong>{states[visit.status]?.[kk ? 1 : 0] ?? visit.status}</strong>
      <p>{residentDate(visit.interval_start, kk)} – {residentDate(visit.interval_end, kk)}</p>
      {actionable && visit.status === "proposed" && Date.parse(visit.interval_end) > Date.now() &&
        <Button disabled={busy} onClick={() => void update(visit, "confirm")}>{kk ? "Уақытты растау" : "Подтвердить время"}</Button>}
      {actionable && visit.status === "confirmed" && Date.parse(visit.interval_start) <= Date.now() &&
        (reporting === visit.id ? <form className="resident-detail-content" onSubmit={event => { event.preventDefault(); if (reason.trim()) void update(visit, "no_show"); }}>
          <label className="grid gap-2">{kk ? "Не болды?" : "Что произошло?"}<Textarea value={reason} onChange={event => setReason(event.target.value)} disabled={busy} required /></label>
          <Button disabled={busy || !reason.trim()}>{kk ? "Хабарлау" : "Отправить"}</Button>
        </form> : <Button variant="outline" disabled={busy} onClick={() => { setReason(""); setReporting(visit.id); }}>
          {kk ? "Орындаушы келмеді" : "Исполнитель не пришёл"}</Button>)}
    </article>)}
  </CardContent></Card>;
}
