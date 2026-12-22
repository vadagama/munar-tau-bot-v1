import { FileText, Image, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Button } from "../components/cabinet-button";
import { Modal } from "../interactive-ui";
import { apiFetch } from "@munar/client/api";

const reportFileExtensions = ".jpg,.jpeg,.png,.webp,.heic,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp";

export type ReportFile = {
  key: string;
  file: File;
  attachmentId?: string;
  complete?: boolean;
};

function useFilePreview(file?: File) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

const isPhoto = (name: string, mime: string) => mime.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(name);

export function FileGrid({ label, children }: { label: string; children: ReactNode }) {
  return <ul role="list" aria-label={label} className="m-0 mt-3 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-4">
    {children}
  </ul>;
}

function FileTile({ name, photo, url, onOpen, onRemove, disabled, status, measureRef }: {
  name: string;
  photo: boolean;
  url?: string;
  onOpen?: () => void;
  onRemove?: () => void;
  disabled?: boolean;
  status?: string;
  measureRef?: Ref<HTMLDivElement>;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const frameClass = "flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-t-lg bg-muted text-muted-foreground";
  const thumbnail = url && url !== failedUrl
    ? <img src={url} alt="" className="size-full object-cover" loading="lazy" onError={() => setFailedUrl(url)} />
    : photo ? <Image aria-hidden size={28} /> : <FileText aria-hidden size={28} />;
  return <li className="min-w-0 rounded-lg border border-border bg-card shadow-sm">
    <div className="relative" ref={measureRef}>
      {onOpen ? <button type="button" onClick={onOpen}
        className={`${frameClass} ${photo ? "cursor-zoom-in" : "cursor-pointer"} border-0 p-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
        aria-label={`Открыть ${photo ? "фото" : "файл"} ${name}`}>
        {thumbnail}
      </button> : <div className={frameClass}>{thumbnail}</div>}
      {onRemove && <Button size="icon" type="text" disabled={disabled} onClick={onRemove}
        className="absolute top-0.5 right-0.5 text-destructive hover:bg-transparent hover:text-destructive dark:hover:bg-transparent"
        icon={<X aria-hidden className="size-4" strokeWidth={2.5} />}
        aria-label={`Убрать файл ${name}`} title="Убрать файл" />}
    </div>
    <div className="px-2.5 py-2">
      <p className="m-0 truncate text-sm" title={name}>{name}</p>
      {status && <span className="text-xs text-muted-foreground">{status}</span>}
    </div>
  </li>;
}

export function PendingFileTile({ item, disabled, onPreview, onRemove, status }: {
  item: ReportFile;
  disabled: boolean;
  onPreview: () => void;
  onRemove?: () => void;
  status?: string;
}) {
  const photo = isPhoto(item.file.name, item.file.type);
  const url = useFilePreview(photo ? item.file : undefined);
  return <FileTile name={item.file.name} photo={photo} url={url} onOpen={photo ? onPreview : undefined}
    onRemove={onRemove} disabled={disabled} status={status ?? (item.complete ? "Сохранён" : undefined)} />;
}

export type SavedFile = { id: string; filename: string; mime: string };
export type SavedPublicationFile = SavedFile;

export function SavedFileTile({ file, path, onPreview, onError, onRemove, disabled, status }: {
  file: SavedFile;
  path?: string;
  onPreview: (url: string) => void;
  onError: (error: unknown) => void;
  onRemove?: () => void;
  disabled?: boolean;
  status?: string;
}) {
  const photo = isPhoto(file.filename, file.mime);
  const [url, setUrl] = useState<string>();
  const active = useRef(true);
  const placeholder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (!path || !photo || !placeholder.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void apiFetch<{ url: string }>(path).then(result => {
        if (active.current) setUrl(result.url);
      }).catch(() => { /* Кнопка повторяет запрос, если миниатюра недоступна. */ });
    }, { rootMargin: "160px" });
    observer.observe(placeholder.current);
    return () => observer.disconnect();
  }, [path, photo]);
  async function open() {
    if (!path) return;
    try {
      const result = await apiFetch<{ url: string }>(path);
      if (!active.current) return;
      if (photo) {
        setUrl(result.url);
        onPreview(result.url);
      } else window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (error) {
      if (active.current) onError(error);
    }
  }
  return <FileTile name={file.filename} photo={photo} url={url} onOpen={path ? () => void open() : undefined}
    measureRef={placeholder} onRemove={onRemove} disabled={disabled} status={status} />;
}

export function SavedPublicationFiles({ publicationId, files, onError }: {
  publicationId: string;
  files: SavedPublicationFile[];
  onError: (error: unknown) => void;
}) {
  return <SavedFileGallery files={files} label="Вложения публикации"
    filePath={file => `/v1/publications/${encodeURIComponent(publicationId)}/files/${encodeURIComponent(file.id)}/url`}
    onError={onError} />;
}

export function SavedFileGallery({ files, label, filePath, onError }: {
  files: SavedFile[];
  label: string;
  filePath: (file: SavedFile) => string;
  onError: (error: unknown) => void;
}) {
  const [preview, setPreview] = useState<{ title: string; url: string }>();
  if (!files.length) return null;
  return <>
    <FileGrid label={label}>
      {files.map(file => <SavedFileTile key={file.id} file={file}
        path={filePath(file)}
        onPreview={url => setPreview({ title: file.filename, url })} onError={onError} />)}
    </FileGrid>
    <Modal open={!!preview} title={preview?.title ?? "Фото"} onCancel={() => setPreview(undefined)} footer={null}>
      {preview && <img src={preview.url} alt={preview.title} className="mx-auto max-h-[70vh] max-w-full object-contain" />}
    </Modal>
  </>;
}

export function AddReportFiles({ disabled, onAdd, icon }: {
  disabled: boolean;
  onAdd: (files: File[]) => void;
  icon?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" accept={reportFileExtensions} multiple hidden
      onChange={event => {
        onAdd(Array.from(event.currentTarget.files ?? []));
        event.currentTarget.value = "";
      }} />
    <Button disabled={disabled} icon={icon}
      onClick={() => input.current?.click()}>Добавить фото или документы</Button>
  </>;
}

export function ReportPhotoPreview({ file, saved, onClose }: {
  file?: File;
  saved?: { title: string; url: string };
  onClose: () => void;
}) {
  const previewUrl = useFilePreview(file) ?? saved?.url;
  const title = file?.name ?? saved?.title;
  return <Modal open={!!title} title={title ?? "Фото отчёта"} onCancel={onClose} footer={null}>
    {previewUrl && <img src={previewUrl} alt={title} className="mx-auto max-h-[70vh] max-w-full object-contain" />}
  </Modal>;
}

export function PublicationReportFiles({ files, disabled, onAdd, onRemove }: {
  files: ReportFile[];
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (key: string) => void;
}) {
  const [preview, setPreview] = useState<File>();
  return <div className="mb-4">
    <AddReportFiles disabled={disabled} onAdd={onAdd} />
    {files.length > 0 && <FileGrid label="Файлы отчёта">
      {files.map(item => <PendingFileTile key={item.key} item={item} disabled={disabled}
        onPreview={() => setPreview(item.file)} onRemove={item.complete ? undefined : () => onRemove(item.key)} />)}
    </FileGrid>}
    <ReportPhotoPreview file={preview} onClose={() => setPreview(undefined)} />
  </div>;
}
