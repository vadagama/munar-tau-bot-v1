import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { Button } from "../../admin/src/components/cabinet-button";
import { ConfigurableTable } from "../../admin/src/components/configurable-table";
import { ListFilters, type FilterValues } from "../../admin/src/components/list-filters";
import { PageSearch } from "../../admin/src/components/page-controls";
import { PageLayout } from "../../admin/src/components/page-layout";
import { ThemePreviewPage } from "../../admin/src/pages/theme-preview";
import "../../admin/src/styles/cabinet.css";

export default {
  id: "staff-cabinet",
  title: "Сотрудник/Кабинет",
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export const Workspace: StoryObj = {
  name: "Обращения, доска и очереди",
  render: () => <MemoryRouter><ThemePreviewPage /></MemoryRouter>,
};

const buildings = [
  { value: "1", label: "100/12 корпус 1" },
  { value: "2", label: "100/13 корпус 2" },
];
const statuses = [
  { value: "new", label: "Новая" },
  { value: "in-progress", label: "В работе" },
];
const requests = [
  { number: "3-26-00001", subject: "Не работает освещение", building: "1", state: "new", date: "2026-10-19" },
  { number: "3-26-00002", subject: "Протекает кран", building: "2", state: "in-progress", date: "2026-10-24" },
  { number: "3-26-00003", subject: "Нужен ключ от ворот", building: "1", state: "in-progress", date: "2026-10-25" },
];

function FilterToolbarExample() {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<FilterValues>({ from: "", to: "" });
  const query = search.trim().toLocaleLowerCase("ru");
  const rows = requests.filter(row =>
    `${row.number} ${row.subject}`.toLocaleLowerCase("ru").includes(query) &&
    (!filters.related || row.building === filters.related) &&
    (!filters.state || row.state === filters.state) &&
    (!filters.from || row.date >= filters.from) &&
    (!filters.to || row.date <= filters.to)
  );
  return <main className="cabinet-content bg-background p-6">
    <PageLayout
      title="Обращения"
      actions={<Button onClick={() => { setSearch(""); setFilters({ from: "", to: "" }); }}>Сбросить поиск и фильтры</Button>}
      filters={<ListFilters
        search={<PageSearch aria-label="Поиск обращений" placeholder="Номер или описание" value={search}
          onChange={event => setSearch(event.target.value)} />}
        values={filters}
        onChange={setFilters}
        relatedLabel="Фильтр по зданию"
        relatedOptions={buildings}
        stateLabel="Статус обращения"
        stateOptions={statuses}
      />}
    >
      <ConfigurableTable
        storageKey="storybook.columns.requests"
        settingsPlacement="page"
        rowKey="number"
        dataSource={rows}
        locale={{ emptyText: "Обращения не найдены" }}
        columns={[
          { title: "Номер", dataIndex: "number" },
          { title: "Описание", dataIndex: "subject" },
          { title: "Здание", dataIndex: "building", render: value => buildings.find(option => option.value === value)?.label },
          { title: "Статус", dataIndex: "state", render: value => statuses.find(option => option.value === value)?.label },
          { title: "Дата регистрации", dataIndex: "date", render: value => String(value).split("-").reverse().join(".") },
        ]}
      />
    </PageLayout>
  </main>;
}

export const FilterToolbar: StoryObj = {
  name: "Поиск, фильтры и колонки",
  render: () => <FilterToolbarExample />,
};
