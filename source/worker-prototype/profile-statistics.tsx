import { Button, Input, Label } from "@munar/ui";
import { useState } from "react";
import { demoDay, reportEvents, type Workspace } from "./model";
import { Panel } from "./task-detail";

const presets = [
  { label: "Сегодня", days: 1 },
  { label: "Неделя", days: 7 },
  { label: "Месяц", days: 30 },
] as const;

type Period = { from: string; to: string };
type Preset = typeof presets[number]["days"];

function countStatistics({ tasks, notices }: Workspace, { from, to }: Period) {
  const includes = (stamp?: string) => {
    const date = stamp?.slice(0, 10);
    return !!date && (!from || date >= from) && (!to || date <= to);
  };
  let done = 0;
  let sent = 0;
  let review = 0;
  let rework = 0;

  for (const task of tasks) {
    const submissions = task.history.filter(event => event.title.startsWith(reportEvents.sent)).reverse();
    // Older demo reports can predate the first submission event in the history.
    const firstRecorded = task.reports.length - submissions.length;
    const sentDates = task.reports.map((report, index) => submissions[index - firstRecorded]?.at ?? report.finished);
    sent += sentDates.filter(includes).length;

    if (task.status === "done" && includes(task.history.find(event => event.title === reportEvents.approved)?.at)) done++;
    if (task.status === "review" && includes(sentDates.at(-1))) review++;
    if (task.status === "rework") {
      const returned = task.history.find(event => event.title === reportEvents.returned)
        ?? notices.find(notice => notice.taskId === task.id && notice.title === "Администратор вернул задание на доработку");
      if (includes(returned?.at)) rework++;
    }
  }

  return [done, sent, review, rework];
}

export function ProfileStatistics({ workspace }: { workspace: Workspace }) {
  const [selection, setSelection] = useState<Preset | Period>(30);
  const period = typeof selection === "number"
    ? { from: demoDay(1 - selection), to: demoDay() }
    : selection;
  const invalid = !!period.from && !!period.to && period.from > period.to;
  const counts = invalid ? [] : countStatistics(workspace, period);

  return <Panel title="Персональная статистика">
    <fieldset className="statistics-period">
      <legend>Период</legend>
      <div className="statistics-presets" role="group" aria-label="Быстрый выбор периода">
        {presets.map(({ label, days }) => <Button key={days} type="button" variant={selection === days ? "secondary" : "outline"}
          aria-pressed={selection === days} onClick={() => setSelection(days)}>{label}</Button>)}
      </div>
      <div className="time-grid statistics-dates">
        <div className="field"><Label htmlFor="statistics-from">С даты</Label>
          <Input id="statistics-from" type="date" value={period.from} aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "statistics-period-error" : undefined}
            onChange={event => setSelection({ ...period, from: event.target.value })} />
        </div>
        <div className="field"><Label htmlFor="statistics-to">По дату</Label>
          <Input id="statistics-to" type="date" value={period.to} aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "statistics-period-error" : undefined}
            onChange={event => setSelection({ ...period, to: event.target.value })} />
        </div>
      </div>
      {invalid && <p id="statistics-period-error" className="statistics-error" role="alert">Дата окончания должна быть не раньше даты начала.</p>}
    </fieldset>
    <dl className="profile-statistics" aria-live="polite" aria-atomic="true">
      {["Принято администратором", "Отправлено отчётов", "На проверке", "На доработке"].map((label, index) => <div key={label}>
        <dt>{label}</dt>
        <dd>{counts[index] ?? "—"}</dd>
      </div>)}
    </dl>
    <p className="subtle">Отчёты считаются по дате отправки, задания — по дате перехода в текущий статус.</p>
  </Panel>;
}
