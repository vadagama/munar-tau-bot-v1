import { Badge, Button, Card, Input } from "@munar/ui";
import {
  CalendarDays, ChevronRight, ClipboardList, Clock3,
  ListFilter, MapPin, Search,
} from "lucide-react";
import { useState } from "react";
import { Select } from "../admin/src/forms-ui/select";
import { dateLabel, deadline, demoDay, queue, statuses, taskNumber, type Queue, type Status, type Task } from "./model";

export function StatusBadge({ status }: { status: Status }) {
  return <Badge variant="secondary" className="state" data-status={status}>{statuses[status]}</Badge>;
}

export function TaskRow({ task }: { task: Task }) {
  return <a className="task-row" href={`#/task/${task.id}`}>
    <div className="task-text">
      <div className="task-meta"><span>{taskNumber(task)}</span>{task.category && <><span className="meta-dot" />{task.category}</>}
        {task.urgent && queue(task.status) === "active" && <Badge variant="secondary" className="priority">Срочно</Badge>}
      </div>
      <h3>{task.title}</h3>
      {task.address && <div className="task-place"><MapPin size={15} aria-hidden="true" />{task.address}</div>}
      <div className="task-timing"><Clock3 size={15} aria-hidden="true" />{deadline(task)}</div>
    </div>
    <div className="task-end"><StatusBadge status={task.status} /><ChevronRight size={18} aria-hidden="true" /></div>
  </a>;
}

const tabs: { value: Queue; label: string }[] = [
  { value: "active", label: "Активные" }, { value: "review", label: "На проверке" }, { value: "archive", label: "Архив" },
];
const statusOptions = Object.entries(statuses).map(([value, label]) => ({ value, label }));

export type TaskFilter = { scope: Queue; status?: Status; quick?: "today" | "urgent" };

export function Overview({ tasks, filter, setFilter, demo = true }: {
  tasks: Task[]; filter: TaskFilter; setFilter: (value: TaskFilter) => void; demo?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { scope, status, quick } = filter;
  const todayOnly = quick === "today";
  const urgentOnly = quick === "urgent";
  const active = tasks.filter(task => queue(task.status) === "active");
  const today = active.filter(task => task.day === demoDay());
  const urgent = active.filter(task => task.urgent);
  const scopedTasks = tasks.filter(task => queue(task.status) === scope);
  const found = scopedTasks.filter(task =>
    (!status || task.status === status) &&
    (!todayOnly || task.day === demoDay()) && (!urgentOnly || task.urgent) &&
    [task.title, task.address, taskNumber(task)].join(" ").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  ).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) ||
    (a.day + a.time).localeCompare(b.day + b.time) * (scope === "active" ? 1 : -1));

  function resetFilters() {
    setSearch("");
    setFilter({ scope });
  }

  return <>
    <div className="page-heading">
      <div><p className="date-heading"><CalendarDays size={15} aria-hidden="true" />{dateLabel(demoDay(), { weekday: "long", day: "numeric", month: "long" })}</p>
        <h1 tabIndex={-1}>Мои задания</h1></div>
      {demo && <Badge variant="outline" className="demo-badge"><span />Демо-режим</Badge>}
    </div>
    <div className="main-column">
      <section className="summary" aria-label="Сводка заданий">
        <div className="summary-caption">Сводка по заданиям</div>
        <div className="summary-metrics">
          <button type="button" aria-pressed={scope === "active" && !quick && !status} onClick={() => setFilter({ scope: "active" })}><strong>{active.length}</strong><span>Активные</span></button>
          <button type="button" aria-pressed={todayOnly} onClick={() => setFilter({ scope: "active", quick: todayOnly ? undefined : "today" })}><strong>{today.length}</strong><span>Срок сегодня</span></button>
          <button type="button" aria-pressed={urgentOnly} onClick={() => setFilter({ scope: "active", quick: urgentOnly ? undefined : "urgent" })}><strong>{urgent.length}</strong><span>Срочные</span></button>
        </div>
      </section>
      <div className="queue-bar" role="group" aria-label="Очередь заданий">
        {tabs.map(tab => <button key={tab.value} type="button" aria-pressed={scope === tab.value}
          onClick={() => setFilter({ scope: tab.value })}>{tab.label}<span>{tasks.filter(task => queue(task.status) === tab.value).length}</span></button>)}
      </div>
      <div className="search-bar">
        <div className="search-field"><Search size={18} aria-hidden="true" />
          <Input type="search" aria-label="Поиск заданий" placeholder="Номер, адрес или название" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Button type="button" variant={filtersOpen || status ? "secondary" : "outline"} size="icon"
          aria-label={status ? `Фильтр состояния: ${statuses[status]}` : "Фильтр состояния задания"}
          aria-expanded={filtersOpen} aria-controls="task-filters" onClick={() => setFiltersOpen(!filtersOpen)}><ListFilter /></Button>
      </div>
      <div hidden={!filtersOpen} id="task-filters" className="filters">
        {filtersOpen && <>
          <label htmlFor="task-status">Состояние задания</label>
          <Select<Status | undefined> id="task-status" prefix={<ListFilter aria-hidden />}
            placeholder="Все состояния во вкладке" allowClear value={status} options={statusOptions}
            onChange={value => setFilter(value ? { scope: queue(value), status: value } : { scope })} />
        </>}
      </div>
      <div className="list-heading"><h2>{status ? statuses[status] : urgentOnly ? "Срочные задания" : todayOnly ? "Срок сегодня" : "Список заданий"}</h2>
        <span aria-live="polite">{found.length} из {scopedTasks.length}</span></div>
      {found.length ? <div className="task-list">{found.map(task => <TaskRow key={task.id} task={task} />)}</div>
        : <Card className="empty-card"><ClipboardList size={28} aria-hidden="true" /><h3>Заданий нет</h3>
          <p>Попробуйте изменить запрос, состояние или вкладку.</p>
          {(search || status || quick) && <Button variant="outline" onClick={resetFilters}>Сбросить фильтры</Button>}</Card>}
    </div>
  </>;
}
