import { useEffect, useState } from "react";
import { ProcessSection } from "./detail-layout";
import { Button, SavedMediaGallery } from "@munar/ui";
import { CircleHelp, CirclePause, CircleX, PlayCircle, Send } from "lucide-react";
import { api } from "./api";
import { langText, stateText, type FileRef, type Lang, type RecordItem } from "./model";
import { WorkerSelect } from "./worker-select";

const actions = {
  submit_result: ["Итоговый ответ", "Қорытынды жауап", Send],
  ask_clarification: ["Запросить уточнение", "Нақтылау сұрау", CircleHelp],
  hold: ["Отложить", "Кейінге қалдыру", CirclePause],
  reject: ["Отклонить", "Қабылдамау", CircleX],
  resume: ["Возобновить", "Жалғастыру", PlayCircle],
  resolve_clarification: ["Снять уточнение", "Нақтылауды аяқтау", CircleHelp],
} as const;
type Action = keyof typeof actions;
type RelatedTask = RecordItem & { reports?: { id: string; version: number; attachments?: FileRef[] }[] };
export type ProcessCard = RecordItem & { version: number; tasks?: RelatedTask[]; complaint_subject_person_id?: string };
const actionsByState: Record<string, Action[]> = {
  in_work: ["submit_result", "ask_clarification", "hold", "reject"],
  reviewing: ["submit_result", "ask_clarification", "hold", "reject"],
  on_hold: ["resume", "reject"], need_clarification: ["resolve_clarification", "hold", "reject"],
};
type Person = { id: string; full_name: string; roles: string[] };
async function resolvePhoto(id: string) {
  return (await api<{url: string}>(`/v1/files/${encodeURIComponent(id)}/url`)).url;
}

export function RequestProcess({ card, lang, busy, run }: {
  card: ProcessCard; lang: Lang; busy: boolean; run: (fn: () => Promise<unknown>) => void;
}) {
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const [action, select] = useState<Action>();
  const [text, setText] = useState("");
  const [reportId, setReport] = useState("");
  const [person, setPerson] = useState("");
  const [date, setDate] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [failed, setFailed] = useState(false);
  const base = "/v1/requests/" + card.id;
  useEffect(() => {
    if (action !== "hold") return;
    const controller = new AbortController();
    setFailed(false);
    void api<{items: Person[]}>(base + "/task-assignees", {signal:controller.signal})
      .then(({items}) => setPeople(items.filter(p => p.id !== card.complaint_subject_person_id && p.roles.some(role => ["chairman","deputy","administrator"].includes(role)))))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [action, base, card.complaint_subject_person_id]);
  const available = actionsByState[card.state];
  if (!available) return null;
  const tasks = card.tasks ?? [];
  const open = tasks.filter(task => !["accepted_admin","canceled"].includes(task.state));
  const reports = tasks.flatMap(task => {
    const report = task.state === "accepted_admin" && task.reports?.at(-1);
    return report ? [{...report, number: task.number}] : [];
  });
  const photos = reports.find(r => r.id === reportId)?.attachments?.filter(f => f.mime?.startsWith("image/")) ?? [];
  function choose(next?: Action) {
    select(next); setText(""); setReport(""); setPerson(""); setDate("");
  }
  const status = stateText(card, "requests", lang);
  return <ProcessSection lang={lang} status={status}>
    <strong>{card.state === "in_work" ? t("Обращение в работе","Өтініш орындалуда") : status}</strong>
    {!!open.length && <p>{t("Незакрытые связанные задания","Ашық байланысты тапсырмалар")}: {open.length}</p>}
    {!action ? <div className="actions">{available.map(key => {
      const [ru, kk, Icon] = actions[key];
      return <Button key={key} disabled={busy} variant={key === available[0] ? "default" : "outline"} onClick={() => choose(key)}><Icon size={16}/>{t(ru,kk)}</Button>;
    })}</div> : <form onSubmit={event => {
      event.preventDefault();
      const reason = text.trim();
      if (!reason) return;
      const payload = action === "submit_result"
        ? {confirmation_payload: {summary: reason, document_version_ids: [], ...(reportId && {selected_task_report_id:reportId})}}
        : action === "hold" ? {responsible_person_id:person,next_action_at:new Date(date + ":00+05:00").toISOString()}
        : action === "reject" ? {stop_resolution:reason} : action === "ask_clarification" ? {question:reason} : {};
      run(() => api(base + "/transitions", {method:"POST",body:{action,expected_version:card.version,reason:action === "submit_result" ? undefined : reason,payload}}));
    }}>
      <label>{action === "submit_result" ? t("Итоговый ответ жителю","Тұрғынға қорытынды жауап") : action === "ask_clarification" ? t("Конкретный вопрос","Нақты сұрақ") : t("Причина","Себебі")}
        <textarea required autoFocus value={text} onChange={e => setText(e.target.value)} /></label>
      {action === "submit_result" && <>
        {!!tasks.length && <label>{t("Отчёт по заданию","Тапсырма есебі")}<WorkerSelect disabled={!reports.length} value={reportId} onChange={e => setReport(e.target.value)}>
          <option value="">{reports.length ? t("Без отчёта","Есепсіз") : t("Нет принятых отчётов","Қабылданған есептер жоқ")}</option>
          {reports.map(r => <option key={r.id} value={r.id}>{r.number} · {t("версия","нұсқа")} {r.version}</option>)}</WorkerSelect></label>}
        <SavedMediaGallery fullscreen files={photos} resolveUrl={resolvePhoto} kk={lang === "kk"} />
        {!!open.length && <p>{t("При отправке ответа будут отменены открытые задания","Жауап жіберілгенде ашық тапсырмалар тоқтатылады")}: {open.map(task => task.number).join(", ")}.</p>}
      </>}
      {action === "hold" && <>
        <label>{t("Следующее действие (Алматы)","Келесі әрекет (Алматы)")}<input required type="datetime-local" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>{t("Ответственный","Жауапты қызметкер")}<WorkerSelect required value={person} onChange={e => setPerson(e.target.value)}>
          <option value="">{t("Выберите сотрудника","Қызметкерді таңдаңыз")}</option>
          {people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</WorkerSelect></label>
        {failed && <p role="alert">{t("Не удалось загрузить сотрудников","Қызметкерлер жүктелмеді")}</p>}
      </>}
      <div className="actions"><Button disabled={busy || !text.trim()}>{t(actions[action][0],actions[action][1])}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => choose()}>{t("Отмена","Бас тарту")}</Button></div>
    </form>}
  </ProcessSection>;
}
