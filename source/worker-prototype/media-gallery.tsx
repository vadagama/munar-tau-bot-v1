import { Button } from "@munar/ui";
import { FileText, Play, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Attachment } from "./model";

type MediaKind = "photo" | "video" | "document";
export type MediaItem = {
  id: string;
  title: string;
  kind: MediaKind;
  src: string;
  poster?: string;
  detail?: string;
  description?: string;
  refreshSrc?: () => Promise<string>;
};

export function attachmentKind(file: Pick<File, "name" | "type">): MediaKind {
  if (file.type.startsWith("image/") || /\.(avif|gif|heic|heif|jpe?g|png|webp)$/i.test(file.name)) return "photo";
  if (file.type.startsWith("video/") || /\.(3gp|m4v|mov|mp4|webm)$/i.test(file.name)) return "video";
  return "document";
}

const labels: Record<MediaKind, string> = { photo: "Фото", video: "Видео", document: "Документ" };

export function MediaGallery({ items, remove }: { items: MediaItem[]; remove?: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [preview, setPreview] = useState<MediaItem | null>(null);
  const [mediaError, setMediaError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0);

  function openMaterial(material: MediaItem) {
    if (!dialog.current) return;
    const currentGeneration = ++generation.current;
    setMediaError(false);
    setRefreshing(!!material.refreshSrc);
    setPreview(material);
    dialog.current.showModal();
    if (material.refreshSrc) {
      void material.refreshSrc().then(src => {
        if (generation.current === currentGeneration) setPreview({ ...material, src });
      }).catch(() => {
        if (generation.current !== currentGeneration) return;
        setPreview({ ...material, src: "" });
        setMediaError(true);
      }).finally(() => {
        if (generation.current === currentGeneration) setRefreshing(false);
      });
    }
  }

  return <>
    <ul className="media-grid">
      {items.map(item => <li key={item.id}>
        {item.kind === "document" ? <a className="media-document" href={item.src} download={item.title}>
          <FileText size={22} aria-hidden="true" /><span>{item.title}<small>{labels[item.kind]}</small></span>
        </a> : <button type="button" className="media-item" onClick={() => openMaterial(item)}>
          <span className="media-thumbnail">
            {item.kind === "photo" ? <img src={item.src} alt="" />
              : item.poster ? <img src={item.poster} alt="" />
                : <video src={item.src + "#t=0.1"} muted playsInline preload="metadata" aria-hidden="true" />}
            {item.kind === "video" && <span className="media-play"><Play size={20} aria-hidden="true" /></span>}
          </span>
          <span className="media-name">{item.title}<small>{item.detail ?? labels[item.kind]}</small></span>
        </button>}
        {remove && <Button type="button" variant="outline" size="icon" className="media-remove"
          aria-label={`Удалить файл ${item.title}`} onClick={() => remove(item.id)}><X /></Button>}
      </li>)}
    </ul>
    <dialog ref={dialog} aria-labelledby={titleId} className="media-preview" onClose={() => { generation.current++; setPreview(null); }}>
      <div className="media-preview-header">
        <h2 id={titleId}>{preview?.title}</h2>
        <Button variant="ghost" size="icon" aria-label="Закрыть просмотр" onClick={() => dialog.current?.close()}><X /></Button>
      </div>
      {preview && <div className="media-preview-body">
        {refreshing ? <p role="status">Загрузка материала…</p>
          : mediaError ? <p role="alert">Не удалось открыть материал. {preview.src && <a href={preview.src} download={preview.title}>Скачать файл</a>}</p>
          : preview.kind === "video" ? <video controls playsInline preload="metadata" src={preview.src} poster={preview.poster}
            aria-label={preview.title} onError={() => setMediaError(true)} />
            : <img src={preview.src} alt={preview.description ?? preview.title} onError={() => setMediaError(true)} />}
        {preview.kind === "video" && preview.description && <p className="subtle">{preview.description}</p>}
      </div>}
    </dialog>
  </>;
}

export function ReportAttachments({ files, remove }: { files: Attachment[]; remove?: (id: string) => void }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  useEffect(() => {
    const next = files.map(({ id, file }) => ({
      id, title: file.name, kind: attachmentKind(file), src: URL.createObjectURL(file),
    }));
    setItems(next);
    return () => next.forEach(item => URL.revokeObjectURL(item.src));
  }, [files]);
  return <MediaGallery items={items} remove={remove} />;
}
