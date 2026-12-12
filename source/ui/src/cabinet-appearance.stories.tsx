import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Menu as MenuIcon } from "lucide-react";
import { AppearanceFields } from "../../admin/src/components/cabinet-appearance/appearance-fields";
import { CabinetSidebar } from "../../admin/src/components/cabinet-appearance/sidebar";
import { cabinetSections, CabinetSectionContext, SectionIcon } from "../../admin/src/components/cabinet-appearance/section-icon";
import { RequestKind, RequestUrgency } from "../../admin/src/components/cabinet-appearance/request-markers";
import { PageLayout } from "../../admin/src/components/page-layout";
import { Button } from "../../admin/src/components/cabinet-button";
import { ConfigurableTable } from "../../admin/src/components/configurable-table";
import { Drawer } from "../../admin/src/interactive-ui";
import { DEFAULT_CABINET_APPEARANCE, type CabinetAppearance } from "../../core/src/domains/cabinet/appearance";
import "../../admin/src/styles/cabinet.css";
import "./cabinet-appearance.stories.css";

const meta = {
  id: "cabinet-appearance",
  title: "Сотрудник/Оформление кабинета",
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component: "Общие компоненты кабинета по UI-01. Один каталог Lucide задаёт иконки навигации и заголовков. Меню прокручивается отдельно, иллюстрация закреплена у нижней границы. В кабинете председатель и администратор сохраняют общий вид в разделе «Настройки → Внешний вид». В открытых кабинетах настройки обновляются при возврате во вкладку и во время фонового обновления. В этой истории выбор применяется сразу к превью.",
      },
    },
  },
  argTypes: {
    theme: { name: "Тема", control: "select", options: ["green", "neutral"] },
    artwork: { name: "Иллюстрация", control: "select", options: ["evening", "winter", "none"] },
  },
} satisfies Meta<CabinetAppearance>;
export default meta;

const requests = [
  { number: "ОБ-1047", subject: "Подтопление у входа в подвал", kind: "emergency", urgency: "critical" },
  { number: "ОБ-1046", subject: "Шум вентиляции в подъезде", kind: "complaint", urgency: "high" },
  { number: "ОБ-1045", subject: "Заменить лампу у входа", kind: "request", urgency: "normal" },
  { number: "ОБ-1044", subject: "Когда откроется велопарковка?", kind: "question", urgency: "low" },
];

const items = [
  { key: "/", label: cabinetSections["/"].label },
  { key: "/requests", label: cabinetSections["/requests"].label },
  { key: "settings", label: cabinetSections.settings.label, children: [
    { key: "/settings/appearance", label: cabinetSections["/settings/appearance"].label },
  ] },
];

function RequestTable() {
  return <ConfigurableTable<typeof requests[number]>
    dataSource={requests}
    rowKey="number"
    scroll={{ x: 620 }}
    columns={[
      { title: "Обращение", key: "subject", render: (_, row) => <div>
        <strong>{row.subject}</strong><div className="text-muted-foreground">{row.number}</div>
      </div> },
      { title: "Вид", key: "kind", dataIndex: "kind", render: value => <RequestKind value={value} /> },
      { title: "Срочность", key: "urgency", dataIndex: "urgency", render: value => <RequestUrgency value={value} /> },
    ]}
    mobileRender={row => <div className="appearance-story-card">
      <span className="text-muted-foreground">{row.number}</span>
      <strong>{row.subject}</strong>
      <div><RequestKind value={row.kind} /><RequestUrgency value={row.urgency} /></div>
    </div>}
  />;
}

function AppearanceDemo({ initial, openSettings }: { initial: CabinetAppearance; openSettings: boolean }) {
  const [appearance, setAppearance] = useState(initial);
  const [page, setPage] = useState(openSettings ? "/settings/appearance" : "/requests");
  const [menuOpen, setMenuOpen] = useState(false);
  const isSettings = page === "/settings/appearance";
  const title = isSettings ? "Внешний вид" : page === "/" ? "Главная" : "Обращения";
  const sidebar = <CabinetSidebar appearance={appearance} items={items} active={page}
    onNavigate={key => { setPage(key); setMenuOpen(false); }} />;

  return <div className="appearance-story" data-cabinet-theme={appearance.theme}>
    <aside>{sidebar}</aside>
    <Drawer title="Меню кабинета" placement="left" width="min(320px, 100vw)" open={menuOpen}
      rootClassName="cabinet-menu-drawer" styles={{ body: { padding: 0 } }} onClose={() => setMenuOpen(false)}>
      {sidebar}
    </Drawer>
    <main>
      <header className="appearance-story-top">
        <Button className="appearance-story-menu" aria-label="Открыть меню" type="text" size="icon"
          icon={<MenuIcon aria-hidden="true" />} onClick={() => setMenuOpen(true)} />
        <span>Кабинет ОСИ</span>
      </header>
      <div className="appearance-story-content">
        <CabinetSectionContext.Provider value={page}>
          <PageLayout title={title}>
            {isSettings ? <>
              <p className="text-muted-foreground mb-4">Выберите тему и иллюстрацию. Превью обновится сразу.</p>
              <AppearanceFields value={appearance} onChange={setAppearance} />
            </> : <>
              {page === "/" && <h3>Последние обращения</h3>}
              <RequestTable />
            </>}
          </PageLayout>
        </CabinetSectionContext.Provider>
      </div>
    </main>
  </div>;
}

export const Workspace: StoryObj<CabinetAppearance> = {
  name: "Меню и обращения",
  args: DEFAULT_CABINET_APPEARANCE,
  render: args => <AppearanceDemo key={args.theme + args.artwork} initial={args} openSettings={false} />,
  parameters: { docs: { description: { story: "Иконка «Обращения» повторяется в меню и заголовке. В таблице и мобильных карточках вид различим по иконке и подписи. Срочность обозначается цветом, пиктограммой и полным названием. Голубой означает обычную, серо-зелёный — низкую, янтарный — высокую, красный — критическую." } } },
};

export const Settings: StoryObj<CabinetAppearance> = {
  name: "Выбор темы и иллюстрации",
  args: { theme: "neutral", artwork: "winter" },
  render: args => <AppearanceDemo key={args.theme + args.artwork} initial={args} openSettings />,
  parameters: { docs: { description: { story: "Фирменная зелёная и графитовая темы используют одну светлую рабочую область. Иллюстрация выбирается отдельно. Можно включить вечерний или зимний пейзаж либо оставить один градиент." } } },
};

export const SectionIcons: StoryObj<CabinetAppearance> = {
  name: "Иконки разделов",
  args: DEFAULT_CABINET_APPEARANCE,
  parameters: {
    controls: { include: ["theme"] },
    docs: { description: { story: "Каталог включает основные разделы и вложенные пункты, которые кабинет показывает в зависимости от роли. Для меню и заголовков используется одна пиктограмма на маршрут." } },
  },
  render: ({ theme }) => <main className="appearance-icon-catalog" data-cabinet-theme={theme}>
    <h2>Иконки разделов</h2>
    <ul>{Object.entries(cabinetSections).map(([section, { label }]) => <li key={section}>
      <SectionIcon section={section} />{label}
    </li>)}</ul>
  </main>,
};
