import type { Meta, StoryObj } from "@storybook/react-vite";
import { Alert, AlertDescription, AlertTitle } from "./index";

export default {
  title: "Компоненты/Уведомление",
  component: Alert,
  tags: ["autodocs"],
  args: {
    children: <><AlertTitle>Список обращений обновлён</AlertTitle><AlertDescription>Последние изменения уже видны в кабинете.</AlertDescription></>,
  },
} satisfies Meta<typeof Alert>;

type Story = StoryObj<typeof Alert>;

export const Info: Story = { name: "Информация", args: { variant: "info" } };
export const Warning: Story = {
  name: "Предупреждение",
  args: { variant: "warning", children: <AlertTitle>До окончания срока осталось два часа</AlertTitle> },
};
export const Error: Story = {
  name: "Ошибка",
  args: { variant: "destructive", children: <AlertTitle>Не удалось отправить обращение</AlertTitle> },
};
