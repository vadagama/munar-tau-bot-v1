import { Alert, Badge, Card, Space, Tag, Typography } from "../display-ui";
import { useLayoutEffect, useState } from "react";
import { cabinetTokens as token } from "../lib/cabinet-theme";
import { Col, Drawer, Layout, Popconfirm, Row, Segmented, Table } from "../interactive-ui";
import { Input, Select, Switch } from "../forms-ui";
import { Button } from "../components/cabinet-button";

import { Menu as MenuIcon } from "lucide-react";
import { AppearanceFields } from "../components/cabinet-appearance/appearance-fields";
import { RequestKind, RequestUrgency } from "../components/cabinet-appearance/request-markers";
import { CabinetSectionContext } from "../components/cabinet-appearance/section-icon";
import { CabinetSidebar } from "../components/cabinet-appearance/sidebar";
import { useMobile } from "../lib/use-mobile";
import { DEFAULT_CABINET_APPEARANCE, type CabinetAppearance } from "../../../core/src/domains/cabinet/appearance";
import { PageLayout } from "../components/page-layout";
import { PageSearch } from "../components/page-controls";
import { ProcessOverview } from "../components/process-card";
import { QueueBlock, type QueueRow } from "./queue-block";
import { BoardView } from "./board";
import { type CabinetVariant } from "../lib/cabinet-theme";

const { Header, Sider, Content } = Layout;

// Превью темы кабинета (только DEV, вне Authenticated): одна композиция из
// реальных компонентов в двух вариантах палитры — для выбора направления.
// В продакшен не попадает: маршрут гейтится import.meta.env.DEV в App.tsx.

// Бейдж пункта меню: тихий нейтральный счётчик, только когда есть работа.
function MenuLabel({ label, count }: { label: string; count: number }) {
  if (count <= 0) return <>{label}</>;
  return (
    <Space size={6}>
      <span>{label}</span>
      <Badge count={count} overflowCount={99} color={token.colorTextSecondary} />
    </Space>
  );
}

const MENU_ITEMS = [
  { key: "/", label: "Главная" },
  { key: "/requests", label: <MenuLabel label="Обращения" count={7} /> },
  { key: "/tasks", label: <MenuLabel label="Задания" count={3} /> },
  { key: "works", label: "Работы", children: [
    { key: "/common-works", label: "Общие работы" },
    { key: "/job-templates", label: "Шаблоны работ" },
  ] },
  { key: "/incidents", label: <MenuLabel label="Аварии" count={2} /> },
  { key: "/publications", label: "Публикации" },
  { key: "users", label: "Пользователи", children: [
    { key: "/users/residents", label: "Жители" },
    { key: "/users/staff", label: "Сотрудники" },
  ] },
  { key: "registry", label: "Объекты эксплуатации", children: [
    { key: "/registry/buildings", label: "Здания" },
    { key: "/registry/premises", label: "Помещения" },
    { key: "/registry/phases", label: "Очереди" },
  ] },
  { key: "notifications", label: "Уведомления", children: [
    { key: "/notifications/failures", label: "Ошибки доставки" },
    { key: "/notifications/preferences", label: "Мои настройки" },
  ] },
  { key: "/audit", label: "Журнал действий" },
  { key: "settings", label: "Настройки", children: [
    { key: "/settings/appearance", label: "Внешний вид" },
    { key: "/registry-import", label: "Импорт и экспорт" },
    { key: "/settings/requests", label: "Настройки обращений" },
  ] },
];

const STATUS_COLORS: Record<string, string> = {
  "На рассмотрении": "blue",
  "В работе": "green",
  "Ожидает жильца": "orange",
};

function StatusPill({ label }: { label: string }) {
  return <Tag color={STATUS_COLORS[label]}>{label}</Tag>;
}

const ROWS = [
  { key: "1", kind: "request", urgency: "normal", number: 1042, topic: "Не работает домофон в подъезде 2", building: "Корпус 1", state: "В работе", due: "24.10, 18:00", owner: "Ахметова Д." },
  { key: "2", kind: "emergency", urgency: "critical", number: 1041, topic: "Протекает кровля над паркингом", building: "Корпус 1", state: "На рассмотрении", due: "25.10, 12:00", owner: "Ержанов С." },
  { key: "3", kind: "question", urgency: "low", number: 1039, topic: "Перегорели лампы во дворе", building: "Корпус 2", state: "Новая", due: "—", owner: "— " },
  { key: "4", kind: "complaint", urgency: "high", number: 1036, topic: "Шум ремонтных работ ночью", building: "Корпус 2", state: "Ожидает жильца", due: "23.10, 10:00", owner: "Иманбаев А." },
  { key: "5", kind: "request", urgency: "normal", number: 1031, topic: "Не открывается шлагбаум", building: "Корпус 1", state: "Закрыта", due: "21.10, 16:30", owner: "Садвакасова М." },
];

const COLUMNS = [
  { title: "№", dataIndex: "number", width: 72 },
  { title: "Тема", dataIndex: "topic" },
  { title: "Вид", dataIndex: "kind", render: (value: string) => <RequestKind value={value} /> },
  { title: "Срочность", dataIndex: "urgency", render: (value: string) => <RequestUrgency value={value} /> },
  { title: "Здание", dataIndex: "building", width: 120 },
  { title: "Статус", dataIndex: "state", width: 150, render: (label: string) => <StatusPill label={label} /> },
  { title: "Срок", dataIndex: "due", width: 120 },
  { title: "Исполнитель", dataIndex: "owner", width: 140 },
];

// Демо-строки для секции «Очередь дня»: реальные компоненты home с теми же
// токенами — счётчик Badge и рамка просрочки видны без авторизации.
const DEMO_REQUEST_ROWS: QueueRow[] = [
  { id: "demo-r1", number: 1042, state: "new", building_name: "Корпус 1" },
  { id: "demo-r2", number: 1041, state: "new", building_name: "Корпус 2" },
];
const DEMO_TASK_ROWS: QueueRow[] = [
  { id: "demo-t1", state: "to_accept", title: "Принять задание: домофон в подъезде" },
  { id: "demo-t2", state: "to_accept", title: "Принять задание: кровля над паркингом" },
];

const VARIANT_LABELS: Record<CabinetVariant, string> = {
  green: "A — Зелёный",
  neutral: "B — Нейтральный",
};

// Демо-строки доски: реальные состояния обращений — колонки переносятся,
// внутренняя прокрутка не появляется.
const BOARD_ROWS = [
  { id: "b1", number: 1042, state: "work", topic: "Не работает домофон в подъезде 2" },
  { id: "b2", number: 1041, state: "review", topic: "Протекает кровля над паркингом" },
  { id: "b3", number: 1039, state: "new", topic: "Перегорели лампы во дворе" },
  { id: "b4", number: 1036, state: "waiting", topic: "Шум ремонтных работ ночью" },
  { id: "b5", number: 1031, state: "closed", topic: "Не открывается шлагбаум" },
];

export function ThemePreviewPage() {
  // Стартовый вариант можно задать параметром ?variant=neutral (для скриншотов);
  // в живой сессии вариант переключается сегментом на экране.
  const [appearance, setAppearance] = useState<CabinetAppearance>(() => ({
    ...DEFAULT_CABINET_APPEARANCE,
    theme: new URLSearchParams(window.location.search).get("variant") === "neutral" ? "neutral" : "green",
  }));
  const variant = appearance.theme;
  const narrow = useMobile();
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState("/requests");
  const editAppearance = active === "/settings/appearance";
  const sidebar = <CabinetSidebar appearance={appearance} active={active} items={MENU_ITEMS}
    onNavigate={key => {
      if (key === "/requests" || key === "/settings/appearance") setActive(key);
      setMenuOpen(false);
    }} />;

  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-cabinet-theme");
    root.setAttribute("data-cabinet-theme", variant);
    return () => {
      if (previous === null) root.removeAttribute("data-cabinet-theme");
      else root.setAttribute("data-cabinet-theme", previous);
    };
  }, [variant]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="flex flex-wrap items-center justify-end gap-2 border-b border-solid border-sidebar-border bg-card px-4 py-2">
        <Segmented
          aria-label="Вариант темы кабинета"
          value={variant}
          onChange={theme => setAppearance(previous => ({ ...previous, theme }))}
          options={(Object.keys(VARIANT_LABELS) as CabinetVariant[]).map(key => ({
            label: VARIANT_LABELS[key], value: key,
          }))}
        />
      </div>
      <div className="flex flex-1">
        <Layout>
          {narrow ? <Drawer title="Меню кабинета" placement="left" width="min(320px, 100vw)"
            open={menuOpen} rootClassName="cabinet-menu-drawer" styles={{ body: { padding: 0 } }}
            onClose={() => setMenuOpen(false)}>{sidebar}</Drawer>
            : <Sider theme="light" width={240} className="cabinet-sider">{sidebar}</Sider>}
          <Layout style={{ minWidth: 0 }}>
            <Header style={{
              background: "var(--card)", borderBottom: "1px solid var(--sidebar-border)",
              padding: "8px 24px", display: "flex", flexWrap: "wrap",
              justifyContent: "space-between", alignItems: "center", gap: 12,
            }}>
              <Space size={8}>
                {narrow && <Button type="text" size="icon" aria-label="Открыть меню" icon={<MenuIcon />} onClick={() => setMenuOpen(true)} />}
                <Typography.Text strong style={{ fontSize: 15 }}>Локальное превью кабинета</Typography.Text>
              </Space>
              <Space size={12}>
                <Typography.Text type="secondary">Айгуль Сапарова · председатель</Typography.Text>
                <Button size="small">Выйти</Button>
              </Space>
            </Header>
            <Content style={{ width: "100%", padding: "24px 24px 48px" }}>
              <CabinetSectionContext.Provider value={active}>
              {editAppearance ? <PageLayout title="Внешний вид">
                <p className="text-muted-foreground mb-4">Выбор действует в этом превью.</p>
                <AppearanceFields value={appearance} onChange={setAppearance} />
              </PageLayout> : <PageLayout
                title="Обращения"
                actions={<Space wrap>
                  <Button type="primary">Новое обращение</Button>
                  <Button>Экспорт</Button>
                </Space>}
                filters={<Space wrap>
                  <PageSearch aria-label="Поиск обращений" placeholder="Номер, описание или инициатор" />
                  <Select aria-label="Фильтр по зданию"
                    defaultValue="all"
                    style={{ width: 180 }}
                    options={[
                      { value: "all", label: "Все здания" },
                      { value: "b1", label: "Корпус 1" },
                      { value: "b2", label: "Корпус 2" },
                    ]}
                  />
                  <Select aria-label="Статус обращения"
                    defaultValue="all"
                    style={{ width: 180 }}
                    options={[
                      { value: "all", label: "Все статусы" },
                      { value: "new", label: "Новые" },
                      { value: "work", label: "В работе" },
                    ]}
                  />
                </Space>}
              >
                <ProcessOverview
                  guidance={{
                    title: "Обращение в работе",
                    description: "Ожидаем выполнения работ и итогового ответа ОСИ. Проверьте связанные задания и материалы.",
                    waitingFor: "Исполнители связанных заданий",
                  }}
                  state="В работе"
                  due="2026-10-24T18:00:00+06:00"
                  participant="Ержанов С."
                />
                <Table
                  columns={COLUMNS}
                  dataSource={ROWS}
                  rowKey="key"
                  batchSize={5}
                  size="middle"
                />
                <Alert
                  type="info"
                  showIcon
                  message="Информационное сообщение"
                  description="Пример системной подсказки: доставка уведомления не означает прочтения."
                  style={{ marginTop: 24 }}
                  action={<Button size="small" type="text">Понятно</Button>}
                />
                <div style={{
                  marginTop: 24, background: "var(--card)", border: "1px solid var(--sidebar-border)",
                  borderRadius: "calc(var(--radius) + 6px)", padding: 20, display: "flex", flexDirection: "column", gap: 16,
                }}>
                  <Typography.Text strong>Элементы управления</Typography.Text>
                  <Space wrap>
                    <Button type="primary">Основная</Button>
                    <Button>Обычная</Button>
                    <Button type="dashed">Пунктирная</Button>
                    <Button type="text">Текстовая</Button>
                    <Button type="link">Ссылка</Button>
                    <Popconfirm title="Удалить запись?" okText="Удалить" cancelText="Отмена">
                      <Button danger>Опасная</Button>
                    </Popconfirm>
                  </Space>
                  <Space wrap>
                    <Input aria-label="Текстовое поле" placeholder="Текстовое поле" style={{ width: 220 }} />
                    <Select aria-label="Выбор из списка"
                      defaultValue="a"
                      style={{ width: 160 }}
                      options={[{ value: "a", label: "Выбор из списка" }]}
                    />
                    <Switch aria-label="Переключатель" defaultChecked />
                    <Typography.Text>Переключатель</Typography.Text>
                  </Space>
                  <Space wrap size={4}>
                    <Tag>По умолчанию</Tag>
                    <StatusPill label="В работе" />
                    <StatusPill label="Ожидает жильца" />
                    <Tag color="error">Ошибка</Tag>
                    <Tag color="success">Успех</Tag>
                  </Space>
                </div>
                <div style={{
                  marginTop: 24, background: "var(--card)", border: "1px solid var(--sidebar-border)",
                  borderRadius: "calc(var(--radius) + 6px)", padding: 20, display: "flex", flexDirection: "column", gap: 16,
                }}>
                  <Typography.Text strong>Доска (демо)</Typography.Text>
                  <BoardView
                    columns={[
                      { value: "new", label: "Новая" },
                      { value: "review", label: "На рассмотрении" },
                      { value: "work", label: "В работе" },
                      { value: "waiting", label: "Ожидает жильца" },
                      { value: "closed", label: "Закрыта" },
                    ]}
                    rows={BOARD_ROWS}
                    stateOf={(r) => r.state}
                    renderCard={(r) => (
                      <>
                        <Typography.Text strong style={{ fontSize: 13 }}>№{r.number}</Typography.Text>
                        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }} ellipsis>
                          {r.topic}
                        </Typography.Paragraph>
                      </>
                    )}
                  />
                </div>
                <div style={{
                  marginTop: 24, background: "var(--card)", border: "1px solid var(--sidebar-border)",
                  borderRadius: "calc(var(--radius) + 6px)", padding: 20, display: "flex", flexDirection: "column", gap: 16,
                }}>
                  <Typography.Text strong>Очередь дня (демо)</Typography.Text>
                  <Row gutter={[16, 16]}>
                    <Col xs={24} lg={12}>
                      <QueueBlock
                        title="Обращения: новые"
                        count={5}
                        to="#"
                        rows={DEMO_REQUEST_ROWS}
                        label={(row) => `З-${String(row.number ?? 0)} · Пример обращения`}
                        secondary={(row) => typeof row.building_name === "string" ? row.building_name : undefined}
                      />
                    </Col>
                    <Col xs={24} lg={12}>
                      <QueueBlock
                        title="Задания: принятие и проверка"
                        count={3}
                        to="#"
                        rows={DEMO_TASK_ROWS}
                        label={(row) => typeof row.title === "string" ? row.title : "Пример задания"}
                        secondary={() => "Ожидает принятия"}
                      />
                    </Col>
                  </Row>
                  <Card style={{ borderColor: token.colorErrorBorder }}>
                    <Typography.Text type="danger">
                      Просрочено обращений: 2 — проверьте разделы «Обращения» и «Задания» (демо).
                    </Typography.Text>
                  </Card>
                </div>
              </PageLayout>}
              </CabinetSectionContext.Provider>
            </Content>
          </Layout>
        </Layout>
      </div>
    </div>
  );
}
