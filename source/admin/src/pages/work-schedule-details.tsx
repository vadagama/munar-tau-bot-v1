import { CalendarDays, Clock3 } from "lucide-react";
import { formatDateTime } from "../lib/format-date";
import type { Rule } from "./time-rules";
import "./work-schedule-details.css";

const week = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
function schedule(rule: Rule) {
  const p: Rule["params"] = typeof rule.params === "string" ? JSON.parse(rule.params) : rule.params;
  const days = week.filter((_, i) => (p.days ?? [0,1,2,3,4,5,6]).includes((i + 1) % 7));
  const start = p.start ?? 8, end = p.end ?? 20;
  const time = (hour: number) => String(hour).padStart(2, "0") + ":00";
  return {
    days: days.join(", ") || "Дни не выбраны",
    hours: time(start) + " — " + time(end),
    zone: !p.timezone || p.timezone === "Asia/Almaty" ? "Алматы" : p.timezone,
    lastHour: time(end - 1),
    nextHour: time(start + 1),
    hasExample: end - start >= 2 && end - start < 24 && days.length > 0,
  };
}

export function WorkScheduleDetails({ rule, versions }: { rule: Rule; versions: Rule[] }) {
  if (!rule.version) return <p>Рабочий график ещё не настроен.</p>;
  const current = schedule(rule);
  return <div className="schedule-details">
    <section className="schedule-summary" aria-label="Действующий график">
      <div className="schedule-summary__label"><Clock3 size={18} aria-hidden />Рабочие часы</div>
      <strong className="schedule-summary__hours">{current.hours}</strong>
      <div><CalendarDays size={16} aria-hidden />{current.days}<span>·</span>{current.zone}</div>
    </section>
    <section className="schedule-explanation">
      <h3>Как считается срок</h3>
      <p>Рабочие часы учитываются только в пределах графика. В конце смены отсчёт приостанавливается и продолжается с начала следующей рабочей смены.</p>
      {current.hasExample && <aside><strong>Пример</strong><p>Если отсчёт двух рабочих часов начался в {current.lastHour}, один час пройдёт сегодня, а второй — в следующую смену. Срок закончится в {current.nextHour}.</p></aside>}
      <p>Календарные сроки идут круглосуточно. Изменение графика действует только для новых сроков.</p>
    </section>
    <details className="schedule-history"><summary>История изменений</summary>
      <ul>{versions.map(v => {
        const past = schedule(v);
        return <li key={v.id}><strong>Версия {v.version}</strong> · {formatDateTime(v.created_at)}<p>{v.created_by_name ?? (v.created_by ? "Сотрудник" : "Начальная настройка")}</p><p>{past.hours} · {past.days} · {past.zone}</p>{v.reason && <p>{v.reason}</p>}{v.contract && <p>Условия, версия {v.contract.version}: {v.contract.effect}</p>}</li>;
      })}</ul>
    </details>
  </div>;
}
