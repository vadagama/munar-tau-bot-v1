import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import "./media-attachments.css";
import { Camera, Images, Paperclip } from "lucide-react";
import { useState } from "react";

interface MediaProps {
  kk: boolean;
  busy: boolean;
  imageOnly?: boolean;
  onPick: (files: File[]) => void;
}

function MediaSources({ kk, busy, imageOnly, onPick }: MediaProps) {
  const sources = [
    { id: "camera", Icon: Camera, name: kk ? "Фото түсіру" : "Снять фото", accept: "image/*", capture: "environment" as const },
    { id: "gallery", Icon: Images, name: kk ? "Галереядан таңдау" : "Выбрать из галереи", accept: "image/*,video/*" },
    { id: "files", Icon: Paperclip, name: kk ? "Файлдарды таңдау" : "Выбрать файлы" },
  ];

  return <>{sources.map(({ id, Icon, name, accept, capture }) =>
    <label className="media-source" key={id}>
      <Icon size={17} aria-hidden="true" />{name}
      <input type="file" accept={imageOnly ? "image/*" : accept} capture={capture} multiple={!imageOnly && !capture} disabled={busy} onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length) onPick(files);
      }} />
    </label>,
  )}</>;
}

export function MediaPicker({ kk, busy, imageOnly, onPick }: MediaProps) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button className="media-trigger" variant="ghost" type="button" disabled={busy}>
        <Paperclip size={17} aria-hidden="true" />{kk ? "Файл тіркеу" : "Прикрепить файлы"}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="media-sources" aria-label={kk ? "Тіркеме қосу" : "Добавить вложение"}>
      <MediaSources kk={kk} busy={busy} imageOnly={imageOnly} onPick={files => { onPick(files); setOpen(false); }} />
    </PopoverContent>
  </Popover>;
}
