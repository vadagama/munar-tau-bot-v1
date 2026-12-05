import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ResidentRequestCard, ResidentRequestForm } from "../../resident/src/request-view";

export default { id: "resident-requests", title: "Житель/Обращения" } satisfies Meta;
export const Registered: StoryObj = {
  name: "Зарегистрированное обращение",
  render: () => <ResidentRequestCard kk={false} item={{ id: "demo", number: "З-26-00104", state: "in_work",
    description: "В первом подъезде не работает свет на лестнице.", created_at: "2026-12-05T10:30:00+05:00" }} />,
};
function DraftForm({ kk }: { kk: boolean }) {
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  return <ResidentRequestForm kk={kk} busy={false} location={location} description={description}
    setLocation={setLocation} setDescription={setDescription} onChange={() => {}}
    onCancel={() => { setLocation(""); setDescription(""); }} onSubmit={event => event.preventDefault()} />;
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
