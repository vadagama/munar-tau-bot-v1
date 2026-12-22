import { Alert, AlertDescription, Badge, Button, LoadingPlaceholder } from "@munar/ui";
import "@munar/ui/theme.css";
import { AlertCircle, Bell, ChevronRight, CircleCheck, ClipboardList, LogOut, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandLogo } from "../admin/src/components/brand-logo";
import { dateLabel, loadWorkspace, localStamp, queue, reportEvents, seed, storeWorkspace, type Event, type Task, type Workspace } from "./model";
import { Overview, type TaskFilter } from "./overview";
import { ProfileStatistics } from "./profile-statistics";
import { Panel, TaskDetail } from "./task-detail";
import { ActionForm, canOpen, ReportForm, type Action } from "./task-forms";
import type { WorkAction, WorkerConnection } from "./connection";
import type { Report } from "./model";
import type { RequestDetails } from "./task-request";
import "./styles.css";

const navigation = [
  { url: "/", title: "Задания", Icon: ClipboardList },
  { url: "/notices", title: "Уведомления", Icon: Bell },
  { url: "/profile", title: "Профиль", Icon: UserRound },
];

function readPath() {
  const path = location.hash.slice(1);
  return path && path !== "/visits" ? path : "/";
}

export function WorkerApp({ onSignOut, connection, demoRequests }: {
  onSignOut: () => void; connection?: WorkerConnection; demoRequests?: Partial<Record<string, RequestDetails>>;
}) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const latest = useRef<Workspace | null>(null);
  const [path, setPath] = useState(readPath);
  const [filter, setFilter] = useState<TaskFilter>({ scope: "active" });
  const [notice, setNotice] = useState<{ id: number; message: string } | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [remoteError, setRemoteError] = useState("");
  const [detail, setDetail] = useState<Task | null>(null);
  const [busy, setBusy] = useState(false);
  const changing = useRef(false);
  const main = useRef<HTMLElement>(null);
  const taskScroll = useRef(0);
  const previousPath = useRef(path);
  const refresh = useCallback(async () => {
    try {
      const data = await (connection ? connection.load() : loadWorkspace());
      latest.current = data;
      setWorkspace(data);
      setRemoteError("");
    } catch (error) {
      if (connection) {
        setRemoteError(error instanceof Error ? error.message : "Не удалось загрузить рабочие данные.");
        return;
      }
      const data = seed();
      latest.current = data;
      setWorkspace(data);
      setStorageError(true);
    }
  }, [connection]);
  useEffect(() => {
    void refresh();
    const changePath = () => {
      const next = readPath();
      if (next !== previousPath.current && previousPath.current === "/") taskScroll.current = window.scrollY;
      previousPath.current = next;
      setPath(next);
      if (connection && !changing.current && ["/", "/notices", "/profile"].includes(next)) void refresh();
    };
    const resume = () => {
      if (connection && !changing.current && document.visibilityState === "visible") void refresh();
    };
    addEventListener("hashchange", changePath);
    document.addEventListener("visibilitychange", resume);
    return () => {
      removeEventListener("hashchange", changePath);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [connection, refresh]);
  const [, page, id, sub] = path.split("/");
  const ready = workspace !== null;
  useEffect(() => {
    if (!connection || !ready || page !== "task" || !id) return;
    let current = true;
    setRemoteError("");
    void connection.task(id).then(task => {
      if (current) setDetail(task);
    }).catch(error => {
      if (current) setRemoteError(error instanceof Error ? error.message : "Не удалось открыть задание.");
    });
    return () => { current = false; };
  }, [connection, ready, page, id]);

  useEffect(() => {
    main.current?.querySelector<HTMLElement>("h1:not([hidden] h1)")?.focus({ preventScroll: true });
    window.scrollTo(0, path === "/" ? taskScroll.current : 0);
  }, [path]);

  function update(next: Workspace) {
    latest.current = next;
    setWorkspace(next);
    storeWorkspace(next).then(() => setStorageError(false)).catch(() => setStorageError(true));
  }
  function announce(message: string) {
    setNotice(previous => ({ id: (previous?.id ?? 0) + 1, message }));
  }
  function changeTask(id: string, patch: Partial<Task>, event?: Event, incoming = false) {
    const current = latest.current;
    if (!current) return;
    update({
      tasks: current.tasks.map(task => task.id !== id ? task : {
        ...task, ...patch, history: event ? [event, ...task.history] : task.history,
      }),
      notices: event && incoming ? [{ taskId: id, title: event.title, at: event.at }, ...current.notices] : current.notices,
    });
    if (event) announce(event.title);
  }
  function commit(id: string, title: string, patch: Partial<Task>) {
    changeTask(id, patch, { title, at: localStamp() });
  }
  const currentNav = page === "task" ? "/" : path;
  const task = page !== "task" ? undefined : connection
    ? detail?.id === id ? detail : undefined
    : workspace?.tasks.find(item => item.id === id);
  const unread = workspace?.notices.filter(item => !item.read).length ?? 0;
  const taskUrl = (taskId: string) => `#/task/${taskId}`;
  function markRead(index?: number) {
    const current = latest.current;
    if (!current) return;
    const next = { ...current, notices: current.notices.map((item, i) => ({ ...item, read: item.read || index === undefined || i === index })) };
    if (connection) {
      connection.markRead(next);
      latest.current = next;
      setWorkspace(next);
    } else update(next);
  }
  async function runRemote(operation: () => Promise<void>, title: string, taskId: string, returnToList = false) {
    if (!connection || changing.current) return;
    const origin = readPath();
    changing.current = true;
    setBusy(true);
    setRemoteError("");
    try {
      await operation();
      announce(title);
      await refresh();
      if (origin !== readPath()) return;
      if (returnToList) location.hash = "/";
      else {
        try {
          setDetail(await connection.task(taskId));
          location.hash = taskUrl(taskId);
        } catch (error) {
          setDetail(null);
          setRemoteError(error instanceof Error ? error.message : "Не удалось обновить задание.");
        }
      }
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "CONCURRENT_MODIFICATION" && origin === readPath()) {
        try {
          setDetail(await connection.task(taskId));
          setRemoteError("Задание обновлено. Проверьте изменения и повторите действие.");
          return;
        } catch {
          // The server may have removed the assignment while the form was open.
          setDetail(null);
        }
      }
      setRemoteError(error instanceof Error ? error.message : "Не удалось выполнить действие.");
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }
  function perform(action: WorkAction, title: string, patch: Partial<Task>, fields: Record<string, string> = {}, files?: File[]) {
    if (!task) return;
    if (connection) void runRemote(() => connection.act(task, action, fields, files), title, task.id, action === "decline");
    else commit(task.id, title, patch);
  }
  function saveDraft(draft: Report) {
    if (!task) return;
    if (!connection) {
      changeTask(task.id, { draft });
      return;
    }
    const changed = { ...task, draft };
    setDetail(changed);
    void connection.saveDraft(task.id, draft).then(() => setStorageError(false)).catch(() => setStorageError(true));
  }
  function simulate(task: Task, kind: string) {
    let title = "";
    let patch: Partial<Task> = {};
    if (kind === "visit" && task.visit?.state === "proposed") {
      patch = { visit: { ...task.visit, state: "confirmed" } };
      title = "Житель согласовал время визита";
    } else if (kind === "pause" && task.pauseRequested) {
      patch = { status: "suspended", pauseRequested: false };
      title = "Администратор приостановил задание";
    } else if (kind === "resume" && task.status === "suspended") {
      patch = { status: task.returnState ?? "accepted", returnState: undefined };
      title = "Администратор возобновил задание";
    } else if (kind === "approve" && task.status === "review") {
      patch = { status: "done", remarks: undefined };
      title = reportEvents.approved;
    } else if (kind === "rework" && task.status === "review") {
      patch = { status: "rework", remarks: "Уточните, как проверили результат, и приложите фото общего вида после работы." };
      title = reportEvents.returned;
    }
    if (title) changeTask(task.id, patch, { title, at: localStamp(), text: patch.remarks }, true);
  }
  function profile() {
    if (!workspace) return null;
    const scenarios = workspace.tasks.flatMap(task => {
      if (task.status === "review") return [{ task, key: "approve", label: "Принять отчёт" }, { task, key: "rework", label: "Вернуть на доработку" }];
      if (task.pauseRequested) return [{ task, key: "pause", label: "Приостановить" }];
      if (task.status === "suspended") return [{ task, key: "resume", label: "Возобновить" }];
      if (task.visit?.state === "proposed") return [{ task, key: "visit", label: "Подтвердить визит" }];
      return [];
    });
    return <div className="secondary-page">
      <h1 tabIndex={-1}>Профиль</h1>
      <Panel title={fullName}><p className="subtle">Исполнитель · ОСИ «Мунар Тау»</p></Panel>
      <ProfileStatistics workspace={workspace} />
      {!connection && <Panel title="Демо-события"><p className="subtle">Воспроизведите ответ администратора или жителя и вернитесь к заданию.</p>
        {!!scenarios.length && <ul className="scenario-list">{scenarios.map(({ task, key, label }) => <li key={task.id + key}>
          <a href={taskUrl(task.id)}>ЗД-{task.id} · {task.title}</a><Button variant="outline" onClick={() => simulate(task, key)}>{label}</Button>
        </li>)}</ul>}
        <Button variant="outline" onClick={() => {
          if (window.confirm("Восстановить исходные демо-задания? Локальные отчёты и черновики будут удалены.")) {
            update(seed()); announce("Демо-данные восстановлены");
          }
        }}>Восстановить демо-данные</Button>
      </Panel>}
      <Button variant="outline" className="profile-sign-out" onClick={onSignOut}><LogOut />Выйти из приложения</Button>
    </div>;
  }

  const fullName = connection?.fullName ?? "Данияр Садыков";
  const initials = fullName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  return <div className="worker-surface">
    <header className="topbar"><div className="top-inner">
      <a className="brand" href="#/" aria-label="Мунар Тау, мои задания"><span className="brand-box"><BrandLogo size={26} caption="Кабинет исполнителя" /></span></a>
      <a className="account" href="#/profile" aria-label={`Профиль: ${fullName}`}><span className="avatar">{initials}</span><span>{fullName}<small>Исполнитель</small></span></a>
    </div></header>
    <nav className="navigation" aria-label="Разделы"><div className="nav-inner">
      {navigation.map(({ url, title, Icon }) => <a key={url} href={"#" + url} aria-current={currentNav === url ? "page" : undefined}
        aria-label={url === "/notices" && unread > 0 ? `Уведомления, непрочитанные: ${unread}` : undefined}>
        <span className="nav-icon"><Icon size={21} aria-hidden="true" />
          {url === "/notices" && unread > 0 && <span className="unread-dot" aria-hidden="true" />}
        </span><span>{title}</span>
      </a>)}
    </div></nav>
    <main ref={main} className="screen" id="content">
      {storageError && <Alert role="alert" className="notice-alert"><AlertCircle /><AlertDescription>Не удалось сохранить данные в браузере. Текущие изменения доступны до закрытия страницы.</AlertDescription></Alert>}
      {remoteError && <Alert variant="destructive"><AlertCircle /><AlertDescription>{remoteError}
        {!workspace && <Button variant="outline" onClick={() => void refresh()}>Повторить загрузку</Button>}
      </AlertDescription></Alert>}
      {(!workspace || (connection && page === "task" && !task)) && !remoteError && <LoadingPlaceholder />}
      {workspace && <div hidden={path !== "/"}><Overview tasks={workspace.tasks} filter={filter} setFilter={setFilter} demo={!connection} /></div>}
      {workspace && path === "/notices" && <div className="secondary-page">
        <div className="secondary-heading"><h1 tabIndex={-1}>Уведомления</h1>{unread > 0 && <Button variant="outline" onClick={() => markRead()}>Прочитать все</Button>}</div>
        {!workspace.notices.length && <p className="subtle">Уведомлений пока нет.</p>}
        <div className="notice-rows">{workspace.notices.map((item, index) => <a key={index} className="notice-row" onClick={() => markRead(index)} href={taskUrl(item.taskId)}>
          <span className="small-icon"><Bell size={17} aria-hidden="true" /></span><span><strong>{item.title}</strong><small>{[workspace.tasks.find(task => task.id === item.taskId)?.number ?? (!connection ? `ЗД-${item.taskId}` : ""), `${dateLabel(item.at.slice(0, 10))}, ${item.at.slice(11)}`].filter(Boolean).join(" · ")}</small></span>
          {!item.read && <Badge variant="secondary">Новое</Badge>}<ChevronRight size={16} aria-hidden="true" />
        </a>)}</div>
      </div>}
      {path === "/profile" && profile()}
      {task && (!sub || !canOpen(task, sub)) && <TaskDetail task={task} request={demoRequests?.[task.id] ?? task.request} busy={busy}
        accept={() => task.status === "awaiting" && perform("accept", "Назначение принято", { status: "accepted" })}
        start={() => (task.status === "accepted" || task.status === "rework") && !task.blocker &&
          (!task.visitRequired || task.visit?.state === "confirmed") && perform("start", "Работа начата", { status: "working" })} />}
      {task && sub === "report" && canOpen(task, sub) && <ReportForm key={path} task={task} busy={busy}
        save={saveDraft} send={report => {
          if (connection) {
            void runRemote(async () => {
              await connection.submit(task, report);
              try { await connection.saveDraft(task.id, undefined); } catch { setStorageError(true); }
              setFilter({ scope: "review" });
            }, reportEvents.sent, task.id);
            return;
          }
          commit(task.id, reportEvents.sent,
            { status: "review", draft: undefined, pauseRequested: false, reports: [...task.reports, report] });
          setFilter({ scope: "review" });
          location.hash = taskUrl(task.id);
        }} />}
      {task && sub && sub !== "report" && canOpen(task, sub) && <ActionForm key={path} task={task} busy={busy} connected={!!connection} action={sub as Action} save={(event, patch, fields, files) => {
        if (connection) {
          perform(sub as Action, event.title, patch ?? {}, fields, files);
          return;
        }
        changeTask(task.id, patch ?? {}, event);
        if (patch?.status) setFilter({ scope: queue(patch.status) });
        location.hash = taskUrl(task.id);
      }} />}
      {workspace && !task && (!connection || page !== "task" || !!remoteError) && !["/", "/notices", "/profile"].includes(path) && <div className="secondary-page">
        <h1 tabIndex={-1}>Задание не найдено</h1><Button asChild><a href="#/">К моим заданиям</a></Button>
      </div>}
    </main>
    <div className="announce">
      <span className="toast-announcement" role="status">{notice?.message}</span>
      {notice && <div key={notice.id} className="toast" onAnimationEnd={() => setNotice(current => current === notice ? null : current)}>
        <span className="toast-icon"><CircleCheck size={18} aria-hidden /></span>
        <span className="toast-message" aria-hidden>{notice.message}</span>
        <Button variant="ghost" size="icon" aria-label="Закрыть уведомление" onClick={() => setNotice(null)}><X /></Button>
      </div>}
    </div>
  </div>;
}
