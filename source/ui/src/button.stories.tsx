import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./index";

export default { title: "Компоненты/Кнопка", component: Button, tags: ["autodocs"], args: { children: "Принять задание" } } satisfies Meta<typeof Button>;
type Story = StoryObj<typeof Button>;
export const Primary: Story = { name: "Основное действие" };
export const Secondary: Story = { name: "Вторичное действие", args: { variant: "outline", children: "Назад" } };
export const Disabled: Story = { name: "Недоступное действие", args: { disabled: true } };
