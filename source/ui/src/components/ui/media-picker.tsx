import { Button } from "./button";
import { CameraDialog } from "./media-camera";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Camera, Images, Paperclip } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";

interface MediaProps {
  kk: boolean;
  busy: boolean;
  imageOnly?: boolean;
  onPick: (files: File[]) => void;
}

function pickerMode() {
  const platform = (window as Window & { Telegram?: { WebApp?: { platform?: string } } }).Telegram?.WebApp?.platform;
  if (platform === "tdesktop" || platform === "macos" || platform === "unigram") return "desktop";
  const { userAgent, maxTouchPoints } = navigator;
  const mobile = platform === "android" || platform === "ios"
    || ((navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData?.mobile ?? false)
    || /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)
    || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  if (!mobile) return "desktop";
  return platform && !/^(unknown|web.*)$/i.test(platform) ? "mini-app" : "mobile";
}

export function MediaPicker({ kk, busy, imageOnly, onPick }: MediaProps) {
  const mode = pickerMode();
  const [open, setOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = kk ? "Файл тіркеу" : "Прикрепить файлы";
  const cameraLabel = kk ? "Фото түсіру" : "Снять фото";
  const imageAccept = "image/*";

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;
    onPick(files);
    setOpen(false);
  }

  if (mode === "desktop") return <>
    <Button className="media-trigger" variant="ghost" type="button" disabled={busy} onClick={() => fileInput.current?.click()}>
      <Paperclip size={17} aria-hidden="true" />{title}
    </Button>
    <input ref={fileInput} type="file" hidden aria-label={title} accept={imageOnly ? imageAccept : undefined}
      multiple={!imageOnly} disabled={busy} onChange={pick} />
  </>;

  return <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button ref={trigger} className="media-trigger" variant="ghost" type="button" disabled={busy}>
          <Paperclip size={17} aria-hidden="true" />{title}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="media-sources" aria-label={kk ? "Тіркеме қосу" : "Добавить вложение"}
        onCloseAutoFocus={event => { if (cameraOpen) event.preventDefault(); }}>
        {/* Telegram for Android routes a capture input to the ordinary file chooser. */}
        {mode === "mini-app" ? <button type="button" className="media-source" disabled={busy} onClick={() => {
          setOpen(false);
          setCameraOpen(true);
        }}><Camera size={17} aria-hidden="true" />{cameraLabel}</button> :
          <label className="media-source"><Camera size={17} aria-hidden="true" />{cameraLabel}
            <input type="file" accept={imageAccept} capture="environment" disabled={busy} onChange={pick} />
          </label>}
        <label className="media-source"><Images size={17} aria-hidden="true" />{kk ? "Галереядан таңдау" : "Выбрать из галереи"}
          <input type="file" accept={imageOnly ? imageAccept : "image/*,video/*"} multiple={!imageOnly}
            disabled={busy} onChange={pick} />
        </label>
        {!imageOnly && <label className="media-source"><Paperclip size={17} aria-hidden="true" />{kk ? "Файлды таңдау" : "Выбрать файл"}
          <input type="file" multiple disabled={busy} onChange={pick} />
        </label>}
      </PopoverContent>
    </Popover>
    {cameraOpen && <CameraDialog kk={kk} onPick={file => onPick([file])} onClose={() => {
      setCameraOpen(false);
      trigger.current?.focus();
    }} />}
  </>;
}
