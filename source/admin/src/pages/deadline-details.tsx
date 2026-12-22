import { Clock3 } from "lucide-react";
import type { Rule } from "./time-rules";
import { formatDateTime } from "../lib/format-date";

export const deadlineExamples: Record<string, { start: string; finish: string; effect: string; example: string }> = {
  first_response: {
    start: "Обращение зарегистрировано и получило номер.",
    finish: "Сотрудник дал первый содержательный ответ или обращение завершено.",
    effect: "Система отметит просрочку и уведомит сотрудников, которые обрабатывают обращение.",
    example: "Житель сообщил о протечке. Когда сотрудник ответит, кто придёт и что будет сделано, отсчёт до первого ответа закончится.",
  },
  task_accept: {
    start: "Задание направлено исполнителю.",
    finish: "Исполнитель принял задание или отказался от него. Отсчёт также заканчивается при снятии или отмене назначения.",
    effect: "Администратор получит уведомление. Для принятия задания по-прежнему нужен ответ исполнителя.",
    example: "Слесарю назначили ремонт двери. Если он открыл сообщение, но ещё не принял задание, время на ответ продолжает идти.",
  },
  invite_expiry: {
    start: "Создано приглашение.",
    finish: "Приглашением воспользовались, его отменили или срок действия истёк.",
    effect: "Воспользоваться просроченным приглашением больше нельзя.",
    example: "Собственник отправил приглашение жильцу. Срок уже идёт, даже если жилец ещё не открыл сообщение.",
  },
};

export function DeadlineDetails({rule, duration, history, describe}: {
  rule: Rule; duration: string; history: Rule[]; describe: (version: Rule) => string;
}) {
  const copy = deadlineExamples[rule.key]!;
  return <div className="schedule-details">
    <section className="schedule-summary" aria-label="Действующий срок">
      <div className="schedule-summary__label"><Clock3 size={18} aria-hidden />Срок</div>
      <strong className="schedule-summary__hours">{duration}</strong>
      <p>{rule.params.clock === "working" ? "Учитываются часы по рабочему графику." : "Время идёт круглосуточно, включая выходные."}</p>
    </section>
    <section className="schedule-explanation">
      <h3>Как работает правило</h3>
      <dl className="deadline-steps">
        <dt>Когда начинается</dt><dd>{copy.start}</dd>
        <dt>Когда заканчивается</dt><dd>{copy.finish}</dd>
        <dt>Если время вышло</dt><dd>{copy.effect}</dd>
      </dl>
      <aside><strong>Пример</strong><p>{copy.example}</p></aside>
    </section>
    <details className="schedule-history"><summary>История изменений</summary>
      <ul>{history.map(v => <li key={v.id}><strong>Версия {v.version}</strong> · {formatDateTime(v.created_at)}
        <p>{v.created_by_name ?? (v.created_by ? "Сотрудник" : "Начальная настройка")}</p><p>{describe(v)}</p>{v.reason && <p>{v.reason}</p>}
        {v.contract && <p>Условия, версия {v.contract.version}: {v.contract.effect}</p>}</li>)}</ul>
    </details>
  </div>;
}
