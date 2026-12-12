import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Settings } from "lucide-react";
import { expect, userEvent, within } from "storybook/test";
import { Button } from "../../admin/src/components/cabinet-button";
import { REQUEST_URGENCIES, RequestUrgency } from "../../admin/src/components/cabinet-appearance/request-markers";
import { ConfigurableTable } from "../../admin/src/components/configurable-table";
import { Card, Descriptions } from "../../admin/src/display-ui";
import { Input, Select, Switch } from "../../admin/src/forms-ui";
import { Segmented, Table, Tabs } from "../../admin/src/interactive-ui";
import { ProfileMenu } from "../../admin/src/layouts/profile-menu";
import { BoardView } from "../../admin/src/pages/board";
import "../../admin/src/styles/cabinet.css";

const works = [
  { id: "ОР-11", work: "Убрать придомовую территорию", state: "Выполняется" },
  { id: "ОР-10", work: "Проверить освещение у входа", state: "На проверке" },
  { id: "ОР-9", work: "Заменить доводчик", state: "Запланирована" },
];
const columns = [
  { title: "Номер", dataIndex: "id" },
  { title: "Работа", dataIndex: "work" },
  { title: "Состояние", dataIndex: "state" },
];

export default {
  id: "ui-surfaces",
  title: "Компоненты/Таблицы и карточки",
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component: "Таблицы, карточки и элементы управления используют общие токены темы. Таблица наследует радиус карточки и лёгкую тень, а прокрутка широкой таблицы остаётся внутри её границы. Выберите телефон, планшет или рабочий стол в меню размера экрана.",
      },
    },
  },
} satisfies Meta;

export const Cabinet: StoryObj = {
  name: "Таблица, доска и элементы управления",
  render: () => <div className="mx-auto grid max-w-5xl min-w-0 gap-5">
    <div className="flex flex-wrap items-center gap-3">
      <Select aria-label="Срочность" defaultValue="normal" options={REQUEST_URGENCIES}
        optionRender={option => <RequestUrgency value={option.value} />}
        labelRender={option => <RequestUrgency value={option.value} />} />
      <div className="ms-auto flex items-center gap-2">
        <Button icon={<Settings />} aria-label="Настройки" />
        <ProfileMenu fullName="Анна Соколова" onLogout={() => undefined} />
      </div>
    </div>
    <ConfigurableTable rowKey="id" dataSource={works} columns={columns} />
    <BoardView
      rows={[{ id: "3-26-00030", subject: "Не горит свет в подъезде", state: "review" }]}
      columns={[{ value: "review", label: "Ожидает подтверждения" }]}
      stateOf={row => row.state}
      renderCard={row => <div className="grid gap-1">
        <strong>{row.id}</strong>
        <span>{row.subject}</span>
        <div><RequestUrgency value="normal" /></div>
      </div>}
    />
    <Card title="Поток за период">
      <Descriptions column={{ xs: 1, sm: 3 }}
        items={[{ label: "Поступило", children: 4 }, { label: "Завершено", children: 3 }, { label: "Подтверждено автором", children: 3 }]} />
    </Card>
  </div>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const profile = canvas.getByRole("button", { name: "Профиль" });
    await expect(profile).toHaveTextContent("АС");
    await expect(profile).toHaveAttribute("data-variant", "outline");
    await userEvent.click(profile);
    await expect(await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: "Выйти" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(profile).toHaveAttribute("aria-expanded", "false");
  },
};

export const Scrollable: StoryObj = {
  name: "Широкая таблица с прокруткой",
  render: () => <Table rowKey="id" dataSource={works} scroll={{ x: 840 }} columns={[
    ...columns,
    { title: "Действия", rowActions: true, render: (_, row) => <Button type="link" aria-label={`Открыть ${row.id}`}>Открыть</Button> },
  ]} />,
};

function ControlExamples() {
  const [period, setPeriod] = useState("month");
  return <div className="mx-auto grid max-w-5xl min-w-0 gap-5">
    <div className="flex flex-wrap items-center gap-2">
      <Segmented borderless aria-label="Период" value={period} onChange={setPeriod} options={[
        { value: "day", label: "День" },
        { value: "week", label: "Неделя" },
        { value: "month", label: "Месяц" },
        { value: "year", label: "Год" },
      ]} />
      <Button icon={<Settings />} aria-label="Настройки" />
    </div>
    <Tabs items={[{ key: "active", label: "Активные" }, { key: "archive", label: "Архив" }]} />
    <div className="grid max-w-sm gap-3">
      <Input aria-label="Поиск" placeholder="Номер или описание" />
      <Select aria-label="Срочность" defaultValue="normal" options={REQUEST_URGENCIES}
        optionRender={option => <RequestUrgency value={option.value} />}
        labelRender={option => <RequestUrgency value={option.value} />} />
      <label className="flex items-center gap-2"><Switch /> Показывать завершённые</label>
    </div>
  </div>;
}

export const Controls: StoryObj = {
  name: "Переключатели, вкладки и поля",
  parameters: { docs: { description: { story: "Кнопки, вкладки и поля используют светлую рамку и лёгкую тень. У переключателя периода рамка скрыта. Активный вариант выделяется фоном, а клавиатурный фокус виден отдельно." } } },
  render: () => <ControlExamples />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("radio", { name: "Месяц" })).toBeChecked();
    await userEvent.click(canvas.getByRole("radio", { name: "Неделя" }));
    await expect(canvas.getByRole("radio", { name: "Неделя" })).toBeChecked();
    await userEvent.click(canvas.getByRole("tab", { name: "Архив" }));
    await expect(canvas.getByRole("tab", { name: "Архив" })).toHaveAttribute("aria-selected", "true");
  },
};
