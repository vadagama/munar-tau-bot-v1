import { Button } from "./button";
import { ChevronLeft, ChevronRight, ExternalLink, FileText, Image, Music, Video, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";

function mediaKind(mime: string) {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

function useFileUrl(file: File | undefined) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== "function") {
      setPreview(undefined);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return preview?.file === file ? preview?.url : undefined;
}

function FileThumbnail({ file }: { file: File }) {
  const kind = mediaKind(file.type);
  const url = useFileUrl(kind === "image" ? file : undefined);
  return <Thumbnail kind={kind} url={url} />;
}

function Thumbnail({ kind, url }: { kind: ReturnType<typeof mediaKind>; url?: string }) {
  const [failed, setFailed] = useState<string>();
  if (url && url !== failed) return <img src={url} alt="" loading="lazy" onError={() => setFailed(url)} />;
  const Icon = kind === "image" ? Image : kind === "video" ? Video : kind === "audio" ? Music : FileText;
  return <Icon size={28} aria-hidden="true" />;
}

const previewError = (kk: boolean) => kk ? "Алдын ала қарау қолжетімсіз." : "Предпросмотр недоступен.";

function FilePreview({ file, kk, fullscreen }: { file: File; kk: boolean; fullscreen?: boolean }) {
  const url = useFileUrl(file);
  return url ? <MediaPreview fullscreen={fullscreen} name={file.name} mime={file.type} url={url} kk={kk} /> : null;
}

function MediaPreview({ name, mime, url, kk, remote, fullscreen }: {
  name: string; mime: string; url: string; kk: boolean; remote?: boolean; fullscreen?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const kind = mediaKind(mime);
  const failedPreview = () => setFailed(true);
  const pdf = mime === "application/pdf" && (remote || fullscreen);
  const canOpen = remote || pdf || /^(image\/(jpeg|png|gif|webp|avif|bmp)|video\/(mp4|webm|quicktime)|audio\/(mpeg|ogg|wav|mp4))$/i.test(mime);
  const openLabel = kk ? "Жаңа қойындыда ашу" : "Открыть в новой вкладке";
  return <>
    {!failed && kind === "image" && <img src={url} alt={name} onError={failedPreview} />}
    {!failed && kind === "video" && <video controls playsInline src={url} aria-label={name} onError={failedPreview} />}
    {!failed && kind === "audio" && <audio controls src={url} aria-label={name} onError={failedPreview} />}
    {pdf && <iframe src={url} title={name} className="w-full h-[60vh]" />}
    {(failed || (kind === "file" && !pdf)) && <p>{previewError(kk)}</p>}
    {fullscreen && canOpen ? <Button asChild variant="ghost" size="icon" className="media-viewer-open">
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={openLabel} title={openLabel}>
        <ExternalLink aria-hidden="true" />
      </a>
    </Button> : <div className="actions">
      <Button asChild variant="outline">{remote
        ? <a href={url} target="_blank" rel="noopener noreferrer">{kk ? "Файлды ашу" : "Открыть файл"}</a>
        : <a href={url} download={name}>{kk ? "Жүктеп алу" : "Скачать файл"}</a>}
      </Button>
    </div>}
  </>;
}

export function LocalMediaGallery({ files, kk, busy, onRemove, fullscreen }: {
  fullscreen?: boolean;
  files: readonly File[];
  kk: boolean;
  busy: boolean;
  onRemove: (index: number) => void;
}) {
  return <FileGallery files={files} kk={kk} label={kk ? "Таңдалған файлдар" : "Выбранные файлы"}
    name={file => file.name} fileKey={(file, index) => `${file.name}:${file.size}:${file.lastModified}:${index}`}
    thumbnail={file => <span className="media-file-thumbnail"><FileThumbnail file={file} /></span>} previewContent={file => <FilePreview file={file} kk={kk} fullscreen={fullscreen} />}
    fullscreen={fullscreen} busy={busy} onRemove={onRemove} />;
}

interface SavedFile { id: string; filename: string; mime?: string }

type ResolveFileUrl = (id: string) => Promise<string>;

async function signedFileUrl(resolveUrl: ResolveFileUrl, id: string) {
  const url = await resolveUrl(id);
  if (!/^https?:\/\//i.test(url)) throw new Error("Invalid file URL");
  return url;
}

function SavedFileThumbnail({ file, resolveUrl }: { file: SavedFile; resolveUrl: ResolveFileUrl }) {
  const kind = mediaKind(file.mime ?? "");
  const anchor = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (kind !== "image" || !anchor.current) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void signedFileUrl(resolveUrl, file.id).then(value => { if (active) setUrl(value); }).catch(() => undefined);
    });
    observer.observe(anchor.current);
    return () => { active = false; observer.disconnect(); };
  }, [file.id, kind, resolveUrl]);

  return <span ref={anchor} className="media-file-thumbnail"><Thumbnail kind={kind} url={url} /></span>;
}

function SavedFilePreview({ file, kk, resolveUrl, fullscreen }: { file: SavedFile; fullscreen?: boolean; kk: boolean; resolveUrl: ResolveFileUrl }) {
  const [result, setResult] = useState<{ url: string } | { error: true }>();
  useEffect(() => {
    let active = true;
    void signedFileUrl(resolveUrl, file.id).then(url => { if (active) setResult({ url }); })
      .catch(() => { if (active) setResult({ error: true }); });
    return () => { active = false; };
  }, [file.id, resolveUrl]);

  if (!result) return <p role="status">{kk ? "Жүктелуде…" : "Загрузка…"}</p>;
  if ("error" in result) return <p role="status">{kk ? "Файл қолжетімсіз." : "Файл недоступен."}</p>;
  return <MediaPreview name={file.filename} mime={file.mime ?? ""} url={result.url} kk={kk} remote fullscreen={fullscreen} />;
}

export function SavedMediaGallery({ files, kk, resolveUrl, fullscreen }: { fullscreen?: boolean; files: readonly SavedFile[]; kk: boolean; resolveUrl: ResolveFileUrl }) {
  return <FileGallery files={files} kk={kk} fullscreen={fullscreen} label={kk ? "Тіркемелер" : "Вложения"}
    name={file => file.filename} fileKey={file => file.id}
    thumbnail={file => <SavedFileThumbnail file={file} resolveUrl={resolveUrl} />} previewContent={file => <SavedFilePreview fullscreen={fullscreen} file={file} kk={kk} resolveUrl={resolveUrl} />} />;
}

function FileGallery<T>({ files, kk, label, name, fileKey, thumbnail, previewContent, busy, onRemove, fullscreen }: {
  fullscreen?: boolean;
  files: readonly T[];
  kk: boolean;
  label: string;
  name: (file: T) => string;
  fileKey: (file: T, index: number) => string;
  thumbnail: (file: T) => ReactNode;
  previewContent: (file: T) => ReactNode;
  busy?: boolean;
  onRemove?: (index: number) => void;
}) {
  const [index, setIndex] = useState<number>();
  const preview = index === undefined ? undefined : files[index];
  const multiple = fullscreen && files.length > 1;
  const touch = useRef<{ x: number; y: number }>();
  function move(step: number) {
    setIndex(current => current === undefined ? undefined : (current + step + files.length) % files.length);
  }
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  if (!files.length) return null;

  return <>
    <ul className="media-file-gallery" aria-label={label}>
      {files.map((file, index) => <li key={fileKey(file, index)}>
        <button type="button" className="media-file-tile" onClick={() => {
          setIndex(index);
          dialog.current?.showModal();
        }} aria-label={`${kk ? "Қарау" : "Просмотреть"}: ${name(file)}`}>
          {thumbnail(file)}
          {!fullscreen && <span className="media-file-name" title={name(file)}>{name(file)}</span>}
        </button>
        {onRemove && <Button variant="outline" size="icon" type="button" className="media-file-remove" disabled={busy}
          aria-label={`${kk ? "Алып тастау" : "Убрать"}: ${name(file)}`} onClick={() => onRemove(index)}>
          <X size={16} aria-hidden="true" />
        </Button>}
      </li>)}
    </ul>
    <dialog ref={dialog} className={fullscreen ? "media-viewer" : "media-file-preview"} aria-labelledby={titleId}
      onClose={event => { if (!event.currentTarget.open) setIndex(undefined); }}
      onKeyDown={event => {
        if (!multiple || event.target instanceof HTMLMediaElement) return;
        if (event.key === "ArrowLeft") move(-1);
        if (event.key === "ArrowRight") move(1);
      }}
      onTouchStart={event => {
        const point = event.touches[0];
        touch.current = point && multiple && event.target instanceof HTMLImageElement && event.touches.length === 1
          ? { x: point.clientX, y: point.clientY } : undefined;
      }}
      onTouchEnd={event => {
        const end = event.changedTouches[0];
        if (!touch.current || !end || (window.visualViewport?.scale ?? 1) > 1) return;
        const dx = end.clientX - touch.current.x;
        const dy = end.clientY - touch.current.y;
        touch.current = undefined;
        if (Math.abs(dx) > Math.max(50, Math.abs(dy))) move(dx < 0 ? 1 : -1);
      }}>
      <div className="media-file-preview-header">
        <h2 id={titleId} hidden={fullscreen}>{preview !== undefined && name(preview)}</h2>
        <Button variant={fullscreen ? "ghost" : "outline"} size="icon" type="button"
          aria-label={kk ? "Жабу" : "Закрыть просмотр"} onClick={() => dialog.current?.close()}>
          <X size={16} aria-hidden="true" />
        </Button>
      </div>
      {preview !== undefined && index !== undefined && <Fragment key={fileKey(preview, index)}>
        {previewContent(preview)}
      </Fragment>}
      {multiple && index !== undefined && <div className="media-viewer-controls">
        <Button type="button" variant="ghost" size="icon" aria-label={kk ? "Алдыңғы файл" : "Предыдущий файл"} onClick={() => move(-1)}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <span role="status">{index + 1} / {files.length}</span>
        <Button type="button" variant="ghost" size="icon" aria-label={kk ? "Келесі файл" : "Следующий файл"} onClick={() => move(1)}>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>}
    </dialog>
  </>;
}
