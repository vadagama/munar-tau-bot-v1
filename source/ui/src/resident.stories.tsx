import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import "../../resident/src/styles.css";
import { ResidentRequestCard, ResidentRequestForm } from "../../resident/src/request-view";

export default {
  id: "resident-requests",
  title: "Житель/Обращения",
  parameters: { layout: "fullscreen" },
  decorators: [Story => <div className="resident-ui"><Story /></div>],
} satisfies Meta;
export const Registered: StoryObj = {
  name: "Зарегистрированное обращение",
  render: () => <main><h1>Мои обращения</h1><ResidentRequestCard kk={false} item={{ id: "demo", number: "З-26-00104", state: "in_work",
    description: "В первом подъезде не работает свет на лестнице.", created_at: "2026-12-05T10:30:00+05:00" }} /></main>,
};
function DraftForm({ kk }: { kk: boolean }) {
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("request");
  return <main lang={kk ? "kk" : "ru"}><h1>{kk ? "Жаңа өтініш" : "Новое обращение"}</h1><ResidentRequestForm kk={kk} busy={false} location={location} description={description}
    setLocation={setLocation} setDescription={setDescription} kind={kind} setKind={setKind} onDraft={() => {}} onChange={() => {}}
    onCancel={() => { setLocation(""); setDescription(""); setKind("request"); }} onSubmit={event => event.preventDefault()} /></main>;
}
export const Create: StoryObj = {
  name: "Новое обращение",
  render: () => <DraftForm kk={false} />,
  play: async ({ canvasElement }) => {
    const form = within(canvasElement);
    const send = form.getByRole("button", { name: "Отправить" });
    await expect(send).toBeDisabled();
    await userEvent.type(form.getByLabelText("Адрес или место"), "Дом 1, подъезд 2");
    await userEvent.type(form.getByLabelText("Что произошло?"), "Не горит свет");
    await expect(send).toBeEnabled();
    await userEvent.click(form.getByRole("button", { name: "Назад" }));
    await expect(send).toBeDisabled();
  },
};
export const Kazakh: StoryObj = { name: "Жаңа өтініш", render: () => <DraftForm kk /> };
