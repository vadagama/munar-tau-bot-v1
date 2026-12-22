import { Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardHeader } from "@munar/ui";
import { AlertCircle, ArrowLeft, CalendarDays, CircleCheck, Clock3, History, MapPin, Play, Send } from "lucide-react";
import { dateLabel, deadline, queue, taskNumber, type Report, type Task } from "./model";
import { MediaGallery, ReportAttachments } from "./media-gallery";
import { StatusBadge } from "./overview";
import { TaskRequest, type RequestDetails } from "./task-request";

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card className="panel"><CardHeader><h2>{title}</h2></CardHeader><CardContent>{children}</CardContent></Card>;
}

const stampLabel = (stamp: string) => dateLabel(stamp.slice(0, 10)) + ", " + stamp.slice(11);
export function SubmittedReport({ report, task, index }: { report: Report; task: Task; index: number }) {
  const checks = report.checks;
  return <details className="disclosure">
    <summary>Отчёт {index + 1} · {stampLabel(report.finished)}</summary>
    <dl className="report-summary">{report.volume && <><dt>Выполненный объём</dt><dd>{report.volume}</dd></>}<dt>Результат</dt><dd>{report.result}</dd>
      {checks?.length && task.checklist?.length ? <><dt>Чек-лист</dt><dd><ul>{task.checklist.map((item, i) => <li key={item}>{checks[i] ? "Выполнено" : "Не выполнено"} · {item}</li>)}</ul></dd></> : null}
      {report.missing && <><dt>Запрошено решение по доказательствам</dt><dd>{report.missing}</dd></>}</dl>
    {!!report.files.length && <ReportAttachments files={report.files} />}
    {!!report.savedFiles?.length && <MediaGallery items={report.savedFiles} />}
  </details>;
}

export function TaskDetail({ task, accept, start, request = task.request, busy = false }: {
  task: Task; accept: () => void; start: () => void; request?: RequestDetails; busy?: boolean;
}) {
  const base = `#/task/${task.id}`;
  const executable = task.canExecute !== false;
  const accepted = task.status === "accepted" || task.status === "rework";
  const active = executable && queue(task.status) === "active" && task.status !== "awaiting";
  const canVisit = executable && (accepted || task.status === "working") && task.visitRequired;
  const startReason = task.blocker || (task.visitRequired && task.visit?.state !== "confirmed" ? "Сначала согласуйте время визита." : "");
  const locationAndDue = <>{task.address && <p className="inline-icon"><MapPin size={17} aria-hidden="true" />{task.address}</p>}
    <p className="inline-icon"><Clock3 size={17} aria-hidden="true" />{deadline(task)}</p></>;
  return <div className="detail-page">
    <Button asChild variant="ghost" className="back-link"><a href="#/"><ArrowLeft /> Все задания</a></Button>
    <header className="detail-title">
      <div className="detail-heading"><p className="detail-meta">{[taskNumber(task), task.category].filter(Boolean).join(" · ")}</p><h1 tabIndex={-1}>{task.title}</h1></div>
      <StatusBadge status={task.status} />
      <div className="place-strip">{locationAndDue}</div>
    </header>
    <div className="detail-grid">
      <div className="detail-main">
        {task.remarks && task.status !== "done" && <Alert className="notice-alert"><AlertCircle /><AlertTitle>Замечания администратора</AlertTitle><AlertDescription>{task.remarks}</AlertDescription></Alert>}
        {request && <Panel title="Обращение"><TaskRequest key={task.id} request={request} /></Panel>}
        <Panel title="Информация о задании"><p className="preserve">{task.instruction}</p></Panel>
        {(task.visitRequired || task.visit) && <Panel title="Визит">
          {task.visit ? <><p><strong>{dateLabel(task.visit.day)} · {task.visit.start}–{task.visit.end}</strong></p>
            <p className="subtle">{{ confirmed: "Интервал согласован", proposed: "Ожидает подтверждения жителя", "no-access": "Зафиксировано отсутствие доступа" }[task.visit.state]}</p>
            {task.visit.note && <p className="preserve">{task.visit.note}</p>}</> : <p className="subtle">Доступ нужно согласовать с жителем.</p>}
          {canVisit && <div className="actions-inline">
            <Button variant="outline" asChild><a href={base + "/visit"}><CalendarDays /> {task.visit ? "Предложить другое время" : "Предложить время"}</a></Button>
            {task.visit?.state === "confirmed" && <Button variant="ghost" asChild><a href={base + "/no-access"}>Нет доступа</a></Button>}
          </div>}
        </Panel>}
        {!!task.reports.length && <Panel title="Отчёты">{task.reports.map((report, index) => <SubmittedReport key={index} report={report} task={task} index={index} />)}</Panel>}
        <Panel title="История"><ol className="timeline">{task.history.map((event, i) => <li key={i}>
          <History size={16} aria-hidden="true" /><div><strong>{event.title}</strong><small>{stampLabel(event.at)}</small>
          {event.text && <p className="preserve">{event.text}</p>}</div></li>)}</ol></Panel>
      </div>
      <div className="detail-side">
        <div className="desktop-place"><Panel title="Место и срок">{locationAndDue}</Panel></div>
        {active && <Panel title="Помощь по заданию">
          {task.pauseRequested && <p className="subtle">Запрос приостановки ожидает решения администратора.</p>}
          {(task.status === "accepted" || task.status === "working") && !task.pauseRequested && <Button variant="outline" asChild><a href={base + "/pause"}>Запросить приостановку</a></Button>}
          {task.status === "working" && <Button variant="outline" asChild><a href={base + "/problem"}>Сообщить о проблеме</a></Button>}
          {task.canAsk !== false && <Button variant="outline" asChild><a href={base + "/question"}>Задать вопрос</a></Button>}
        </Panel>}
      </div>
    </div>
    {executable && (task.status === "awaiting" || accepted || task.status === "working") && <div className="work-actions">
      {task.status === "awaiting" && <><Button variant="outline" asChild><a href={base + "/decline"}>Не могу выполнить</a></Button><Button disabled={busy} onClick={accept}><CircleCheck />Принять</Button></>}
      {accepted && <>{startReason && <p className="subtle">{startReason}</p>}<Button disabled={busy || !!startReason} onClick={start}><Play />{task.status === "rework" ? "Начать доработку" : "Начать работу"}</Button></>}
      {task.status === "working" && <Button asChild><a href={base + "/report"}><Send />{task.draft ? "Продолжить отчёт" : "Подготовить отчёт"}</a></Button>}
    </div>}
  </div>;
}
