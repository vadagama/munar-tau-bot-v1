import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./index";

export default {
  title: "Компоненты/Статус",
  component: Badge,
  tags: ["autodocs"],
  args: { variant: "info-light", children: "На рассмотрении" },
} satisfies Meta<typeof Badge>;

export const States: StoryObj<typeof Badge> = {
  name: "Состояния обращения",
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Badge variant="secondary">Новая</Badge>
      <Badge variant="info-light">На рассмотрении</Badge>
      <Badge variant="warning-light">Нужно уточнение</Badge>
      <Badge variant="success-light">Закрыта</Badge>
      <Badge variant="destructive-light">Отказано</Badge>
    </div>
  ),
};
