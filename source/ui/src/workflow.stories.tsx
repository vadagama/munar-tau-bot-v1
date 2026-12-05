import type { Meta, StoryObj } from "@storybook/react-vite";
import { ProcessOverview } from "../../admin/src/components/process-card";
import { taskGuidance } from "../../admin/src/components/process-guidance";
import { Button } from "./index";

export default {
  id: "staff-task",
  title: "Сотрудник/Задание",
  component: ProcessOverview,
  args: { participantLabel: "Исполнитель", participant: "Айжан", dueLabel: "Принять до", due: "2026-12-07T10:30:00+05:00" },
} satisfies Meta<typeof ProcessOverview>;
type Story = StoryObj<typeof ProcessOverview>;
export const AwaitingAcceptance: Story = {
  name: "Ожидает принятия",
  args: { state: "Ожидает принятия", guidance: taskGuidance({ state: "awaiting_acceptance", can_execute: true, assignee_name: "Айжан" }),
    children: <div className="flex flex-wrap gap-2"><Button>Принять</Button><Button variant="outline">Не могу выполнить</Button></div> },
};
export const Rework: Story = {
  name: "Отчёт вернули на доработку",
  args: { state: "На доработке", dueLabel: "Исправить до", guidance: taskGuidance({ state: "rework", can_execute: true, assignee_name: "Айжан" }) },
};
