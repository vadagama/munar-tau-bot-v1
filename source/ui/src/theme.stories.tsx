import type { Meta, StoryObj } from "@storybook/react-vite";

const palette = [
  { name: "Фон", token: "background" },
  { name: "Поверхность", token: "card" },
  { name: "Текст", token: "foreground" },
  { name: "Основное действие", token: "primary" },
  { name: "Вторичное действие", token: "secondary" },
  { name: "Контур", token: "border" },
  { name: "Фокус", token: "ring" },
  { name: "Успех", token: "success" },
  { name: "Информация", token: "info" },
  { name: "Предупреждение", token: "warning" },
  { name: "Ошибка", token: "destructive" },
];

export default { title: "Тема/Палитра" } satisfies Meta;

export const Palette: StoryObj = {
  name: "Токены",
  render: () => (
    <main className="mx-auto max-w-5xl px-2">
      <h1 className="mt-0 text-2xl font-semibold">Тема «Мунар Тау»</h1>
      <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {palette.map(({ name, token }) => (
          <li key={token} className="overflow-hidden rounded-xl border border-solid border-border bg-card text-card-foreground">
            <div className="h-16 border-b border-solid border-border" style={{ backgroundColor: `var(--${token})` }} />
            <div className="p-3">
              <div className="font-medium">{name}</div>
              <code className="text-xs text-muted-foreground">--{token}</code>
            </div>
          </li>
        ))}
      </ul>
    </main>
  ),
};
