import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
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
