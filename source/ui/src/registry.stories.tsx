import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Badge, Button } from "./index";
import { Drawer, Table } from "../../admin/src/interactive-ui";
import { DetailSection } from "../../admin/src/components/detail-section";
import { withColumnSorting } from "../../admin/src/components/table-sorting";

const records = [
  { number: "ЗД-24", title: "Проверить освещение у входа", house: "Корпус 2", state: "Ожидает принятия" },
  { number: "ЗД-18", title: "Заменить доводчик входной двери", house: "Корпус 1", state: "В работе" },
  { number: "ЗД-12", title: "Устранить протечку в паркинге", house: "Паркинг", state: "На проверке" },
];

function StaffQueue() {
  const [task, setTask] = useState<typeof records[number]>();
  return <>
    <h2>Мои задания</h2>
    <Table rowKey="number" dataSource={records} pagination={{ pageSize: 2 }} columns={[
      withColumnSorting({ key: "number", title: "Номер", dataIndex: "number", render: (_, row: typeof records[number]) =>
        <Button variant="link" onClick={() => setTask(row)}>{row.number}</Button> }),
      withColumnSorting({ key: "title", title: "Работа", dataIndex: "title" }),
      { key: "state", title: "Состояние", dataIndex: "state", render: state => <Badge variant="secondary">{state}</Badge> },
    ]}/>
    <Drawer open={!!task} title={task?.number} onClose={() => setTask(undefined)} width="min(520px, 100vw)">
      {task && <DetailSection title="Инструкция"><strong>{task.title}</strong><span>{task.house}</span>
        <Badge variant="secondary">{task.state}</Badge></DetailSection>}
    </Drawer>
  </>;
}

export default { id: "staff-queue", title: "Сотрудник/Список заданий", component: StaffQueue } satisfies Meta<typeof StaffQueue>;
export const ListAndDetails: StoryObj<typeof StaffQueue> = {
  name: "Сортировка, страницы и карточка",
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const document = within(canvasElement.ownerDocument.body);
    const sort = canvas.getByRole("button", { name: "Номер" });
    await userEvent.click(sort);
    await expect(canvas.getByRole("columnheader", { name: "Номер" })).toHaveAttribute("aria-sort", "ascending");
    await expect(canvas.getByRole("button", { name: "ЗД-12" })).toBeVisible();
    await userEvent.click(sort);
    await userEvent.click(sort);
    await userEvent.click(canvas.getByRole("button", { name: "Следующая страница" }));
    const open = canvas.getByRole("button", { name: "ЗД-12" });
    await userEvent.click(open);
    const details = await document.findByRole("dialog", { name: "ЗД-12" });
    await expect(within(details).getByText("Устранить протечку в паркинге")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(document.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Предыдущая страница" }));
  },
};
