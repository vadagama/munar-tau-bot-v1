import { formatBuildingAddress } from "../../../core/src/locales/registry";
import { Alert, Badge, Card, Empty, List, LoadingPlaceholder, Space, Tag, Typography } from "../display-ui";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { cabinetTokens as token } from "../lib/cabinet-theme";
import { Modal, Segmented } from "../interactive-ui";
import { Select, Switch } from "../forms-ui";
import { Button } from "../components/cabinet-button";
import { Settings, GripVertical, ArrowUp, ArrowDown } from "lucide-react";
import { Link } from "react-router-dom";
import { PageLayout } from "../components/page-layout";
import { dashboardPeriodOptions, useDashboardIdentity, useDashboardResource, parseDashboardPreferences, moveWidget, type DashboardPreferences, type DashboardResponse } from "../lib/dashboard";
import { AssistantPanel } from "../assistant/assistant-panel";
import { DashboardApplicationsChart, DashboardChart, DashboardIncidentsChart, DashboardQualityChart, DashboardRegistrationsChart, DashboardTasksChart, DashboardTasksWorkload } from "./home-charts";
import "./home.css";

const states: Record<string, string> = { new: "Новое", reviewing: "На рассмотрении", need_clarification: "Нужно уточнение", in_work: "В работе", on_hold: "Отложено", awaiting_confirmation: "Ожидает подтверждения", rework: "На доработке", pending_review: "На проверке", disputed: "Оспаривается", created: "Ожидает назначения", awaiting_acceptance: "Ожидает принятия", on_review: "На проверке", signal_check: "Проверка сигнала", confirmed: "Подтверждена", mitigation: "Устранение", recovery_check: "Проверка устранения" };

function swapWidgets(order: string[], source: string, target: string) {
  return order.map(id => id === source ? target : id === target ? source : id);
}

type WidgetDrag = { source: string; target: string | null; pointerId: number; rows: string };

export function HomePage() {
  const { identity, key } = useDashboardIdentity();
  if (!identity) return <LoadingPlaceholder />;
  return <Dashboard key={key} storageKey={`dashboard:v1:${identity.me.profile.id}:${identity.me.person.id}:${identity.me.person.is_test}`} />;
}
function Dashboard({ storageKey }: { storageKey: string }) {
  const result = useDashboardResource<DashboardResponse>("/v1/dashboard");
  const [preferences, setPreferences] = useState(() => {
    try { return parseDashboardPreferences(localStorage.getItem(storageKey)); } catch { return parseDashboardPreferences(null); }
  });
  const [settings, setSettings] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<WidgetDrag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const { period } = preferences;
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    function cancel(event: KeyboardEvent) {
      if (event.key === "Escape") setDrag(null);
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [dragging]);
  function save(next: DashboardPreferences) {
    setPreferences(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setStorageError(false); } catch { setStorageError(true); }
  }
  const widgets = result.data?.widgets ?? [];
  const available = [...widgets.map(w => ({ id: w.id, title: w.title })),
    ...(result.data?.analytics ? [
      { id: "flow", title: "Динамика обращений" }, { id: "kinds", title: "Виды обращений" },
      { id: "lead", title: "Длительность обращений" }, { id: "overdue", title: "Просрочки" }, { id: "rating", title: "Оценки жителей" },
      { id: "application-flow", title: "Динамика заявок" }, { id: "application-states", title: "Состояние заявок" },
      { id: "task-flow", title: "Динамика заданий" }, { id: "task-states", title: "Состояния заданий" }, { id: "task-load", title: "Нагрузка исполнителей" },
      { id: "incident-flow", title: "Динамика аварий" },
      ...(result.data?.registration_analytics ? [{ id: "registrations-flow", title: "Регистрации жителей" }] : []),
    ] : [])];
  const visible = preferences.order.filter(id => available.some(w => w.id === id) && !preferences.hidden.includes(id));
  const preview = drag?.target ? swapWidgets(visible, drag.source, drag.target) : visible;
  function saveOrder(id: string, order: string[]) {
    save({ ...preferences, order });
    setAnnouncement(`Виджет «${available.find(w => w.id === id)?.title}» перемещён`);
  }
  function targetAt(event: PointerEvent<HTMLSpanElement>, source: string) {
    const slot = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-widget-slot]");
    const id = slot && grid.current?.contains(slot) ? slot.dataset.widgetSlot : undefined;
    return id && id !== source && visible.includes(id) ? id : null;
  }
  return <PageLayout title="Главная" extra={<div className="home-header-controls">
    {result.data?.analytics && <Segmented borderless aria-label="Период графиков" value={period}
      options={dashboardPeriodOptions} onChange={nextPeriod => save({ ...preferences, period: nextPeriod })} />}
    <Button icon={<Settings />} aria-label="Настроить виджеты" onClick={() => setSettings(true)} disabled={!result.data} />
  </div>}>
    {result.error && <Alert type={result.data ? "warning" : "error"} showIcon message={result.data ? "Не удалось обновить главную" : "Не удалось загрузить главную"} description={result.error} action={<Button onClick={() => void result.reload()}>Повторить</Button>} />}
    {result.loading && <LoadingPlaceholder />}
    {storageError && <Alert type="warning" message="Настройки применены. Браузер не позволил сохранить их для следующего посещения." />}
    <AssistantPanel />
    <span className="home-sr-only" role="status">{announcement}</span>
    <div ref={grid} className="home-grid" data-dragging={dragging || undefined}
      style={drag ? { gridTemplateRows: drag.rows } : undefined}>
      {visible.map((id, index) => {
        const widget = widgets.find(w => w.id === id);
        const title = available.find(w => w.id === id)!.title;
        const slot = preview.indexOf(id);
        const draggingSource = drag?.source === id;
        return <section key={id} className="home-widget" aria-label={title} data-widget-id={id}
          data-widget-slot={visible[slot]} style={drag ? { order: slot } : undefined}
          data-drag-source={draggingSource || undefined}
          data-drop-preview={draggingSource && !!drag?.target || undefined}>
          <Card title={<Space wrap><span>{title}</span>{widget && <Badge count={widget.total} showZero overflowCount={99999} color={token.colorTextSecondary} />}</Space>}
            extra={<Space size={0}>
              <Button type="text" size="small" className="border-0 bg-transparent shadow-none hover:bg-transparent" icon={<ArrowUp />} aria-label={`Переместить выше: ${title}`} disabled={dragging || index === 0} onClick={() => saveOrder(id, moveWidget(preferences.order, id, visible[index - 1]!))} />
              <Button type="text" size="small" className="border-0 bg-transparent shadow-none hover:bg-transparent" icon={<ArrowDown />} aria-label={`Переместить ниже: ${title}`} disabled={dragging || index === visible.length - 1} onClick={() => saveOrder(id, moveWidget(preferences.order, id, visible[index + 1]!))} />
              <span className="home-drag" title="Перетащить виджет" aria-hidden="true"
                onPointerDown={e => {
                  if (e.button !== 0 || drag || !grid.current) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  // Keep slots fixed even when widgets of different heights trade places.
                  setDrag({ source: id, target: null, pointerId: e.pointerId, rows: getComputedStyle(grid.current).gridTemplateRows });
                }}
                onPointerMove={e => {
                  if (drag?.pointerId !== e.pointerId) return;
                  const target = targetAt(e, id);
                  if (target !== drag.target) setDrag({ ...drag, target });
                }}
                onPointerUp={e => {
                  if (drag?.pointerId !== e.pointerId) return;
                  const target = targetAt(e, id);
                  if (target) saveOrder(id, swapWidgets(preferences.order, id, target));
                  setDrag(null);
                }}
                onLostPointerCapture={e => { if (drag?.pointerId === e.pointerId) setDrag(null); }}
                onPointerCancel={e => { if (drag?.pointerId === e.pointerId) setDrag(null); }}><GripVertical /></span>
            </Space>}>
            {widget ? <>
              <List dataSource={widget.items.slice(0, preferences.limits[id] ?? 5)} locale={{ emptyText: "Нет записей, требующих внимания" }} renderItem={item => <List.Item key={item.id}>
                <div className="home-item"><Link to={item.href}>{item.label}</Link>
                  <Space wrap size="small"><Typography.Text type="secondary">{states[item.state] ?? item.state}</Typography.Text>{item.overdue && <Tag color="error">Просрочено</Tag>}</Space>
                  <Space wrap size={4}>{[item.building, item.premises].map((place, index) => {
                    if (!place) return null;
                    const label = index === 0
                      ? formatBuildingAddress(place.label) + (item.premises ? "," : "")
                      : item.building ? place.label.replace(/^./u, first => first.toLowerCase()) : place.label;
                    return place.href ? <Link key={index} to={place.href}>{label}</Link> : <Typography.Text key={index} type="secondary">{label}</Typography.Text>;
                  })}</Space>
                </div>
              </List.Item>} />
              <Link to={widget.href}>Открыть список ({widget.total}) →</Link>
            </> : id === "flow" || id === "kinds" ? <DashboardChart kind={id} period={period} />
              : id === "application-flow" || id === "application-states" ? <DashboardApplicationsChart kind={id} period={period} />
              : id === "task-flow" || id === "task-states" ? <DashboardTasksChart kind={id} period={period} />
              : id === "lead" || id === "overdue" || id === "rating" ? <DashboardQualityChart kind={id} period={period} />
              : id === "task-load" ? <DashboardTasksWorkload />
              : id === "incident-flow" ? <DashboardIncidentsChart period={period} />
              : <DashboardRegistrationsChart period={period} />}
          </Card>
        </section>;
      })}
    </div>
    {result.data && visible.length === 0 && <Empty description={available.length ? "Все виджеты скрыты. Выберите их в настройках." : "Для ваших полномочий нет доступных виджетов."} />}
    <Modal title="Настройки главной" open={settings} onCancel={() => setSettings(false)} footer={<Button type="primary" onClick={() => setSettings(false)}>Готово</Button>}>
      <Typography.Paragraph type="secondary">Изменения сохраняются автоматически в этом браузере. Доступные виджеты определяются вашими полномочиями. Переключатель показывает и скрывает виджет, порядок можно менять перетаскиванием или стрелками.</Typography.Paragraph>
      <List dataSource={available} renderItem={w => <List.Item
        actions={widgets.some(x => x.id === w.id) ? [<Select key="limit" aria-label={`Количество записей: ${w.title}`} value={preferences.limits[w.id] ?? 5} options={[3, 5, 10, 20].map(value => ({ value, label: `${value} ${value === 3 ? "записи" : "записей"}` }))} onChange={n => save({ ...preferences, limits: { ...preferences.limits, [w.id]: n } })} />] : undefined}>
        <label className="home-toggle-row">
          <Switch aria-label={`Показывать: ${w.title}`} checked={!preferences.hidden.includes(w.id)} onChange={checked => save({ ...preferences, hidden: checked ? preferences.hidden.filter(id => id !== w.id) : [...preferences.hidden, w.id] })} />
          <span>{w.title}</span>
        </label>
      </List.Item>} />
    </Modal>
  </PageLayout>;
}
