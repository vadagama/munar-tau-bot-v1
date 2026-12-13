import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn } from "storybook/test";
import { Card, CardContent, LocalMediaGallery, MediaPicker } from "./index";

const courtyard = new URL("../../admin/src/assets/login-bg.jpg", import.meta.url).href;

interface AttachmentControls {
  kk: boolean;
  busy: boolean;
  imageOnly: boolean;
}

function AttachmentExample({ kk, busy, imageOnly, initialFiles }: AttachmentControls & { initialFiles: File[] }) {
  const [files, setFiles] = useState(initialFiles);
  const visibleFiles = imageOnly ? files.filter(file => file.type.startsWith("image/")).slice(0, 1) : files;
  return <Card className="w-full max-w-lg">
    <CardContent className="grid gap-3">
      <MediaPicker kk={kk} busy={busy} imageOnly={imageOnly}
        onPick={items => setFiles(previous => imageOnly ? items.slice(0, 1) : [...previous, ...items])} />
      <LocalMediaGallery kk={kk} busy={busy} files={visibleFiles} onRemove={index => {
        const removed = visibleFiles[index];
        setFiles(previous => previous.filter(file => file !== removed));
      }} />
    </CardContent>
  </Card>;
}

const meta = {
  title: "Компоненты/Медиа и вложения",
  component: MediaPicker,
  args: { kk: false, busy: false, imageOnly: false, onPick: fn() },
  argTypes: {
    kk: { name: "Қазақша", control: "boolean" },
    busy: { name: "Выбор заблокирован", control: "boolean" },
    imageOnly: { name: "Только одно изображение", control: "boolean" },
    onPick: { table: { disable: true } },
  },
  render: (args, { loaded }) => <AttachmentExample {...args} imageOnly={args.imageOnly ?? false} initialFiles={loaded.files ?? []} />,
} satisfies Meta<typeof MediaPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Picker: Story = { name: "Выбор медиа" };
export const Gallery: Story = {
  name: "Галерея с просмотром",
  loaders: [async () => {
    const photo = await (await fetch(courtyard)).blob();
    return { files: [
      new File([photo], "Двор Мунар Тау.jpg", { type: "image/jpeg" }),
      new File(["Материалы к тестовому обращению"], "Описание.txt", { type: "text/plain" }),
    ] };
  }],
};
export const ImageOnly: Story = { name: "Одно изображение", args: { imageOnly: true } };
