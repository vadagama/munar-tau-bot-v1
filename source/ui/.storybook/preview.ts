import "../src/theme.css";
import "./preview.css";
import { DocsPage } from "./docs-page";
import type { Preview } from "@storybook/react-vite";

document.documentElement.lang = "ru";

export default {
  parameters: {
    layout: "padded",
    docs: { page: DocsPage },
    backgrounds: { disable: true },
    options: {
      storySort: {
        order: ["Тема", "Компоненты", "Сотрудник", "Житель", "Лендинг"],
        locales: "ru",
      },
    },
    viewport: {
      options: {
        phone: { name: "Телефон · 390 px", styles: { width: "390px", height: "844px" } },
        tablet: { name: "Планшет · 834 px", styles: { width: "834px", height: "1112px" } },
        desktop: { name: "Рабочий стол · 1440 px", styles: { width: "1440px", height: "900px" } },
      },
    },
  },
} satisfies Preview;
