import { Badge, Button, Input, Textarea } from "@munar/ui";
import { ArrowLeft, Camera, ChevronDown, ChevronRight, Clock, File, Images, MapPin, Paperclip, X } from "lucide-react";
import { cloneElement, useEffect, useId, useState, type ChangeEvent, type FormEvent, type ReactElement, type ReactNode } from "react";
import { newId, dateLabel, type Attachment, type Entry, type Language, type Workspace } from "./model";

export type Update = (transform: (previous: Workspace) => Workspace, feedback?: string) => void;
export function Page({ title, detail, back, action }: { title: string; detail?: string; back?: string; action?: ReactNode }) {
  return <>
    {back && <a className="back" href={`#${back}`}><ArrowLeft size={18} /> Назад</a>}
    <header className="page-heading"><div><h1 tabIndex={-1}>{title}</h1>{detail && <p>{detail}</p>}</div>{action}</header>
  </>;
}
export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="panel">{title && <h2>{title}</h2>}{children}</section>;
}
export function LinkButton({ to, children, primary = false }: { to: string; children: ReactNode; primary?: boolean }) {
  return <Button asChild variant={primary ? "default" : "outline"}><a href={`#${to}`}>{children}</a></Button>;
}
export function Row({ to, title, meta, status, icon, onOpen }: { to: string; title: string; meta?: string; status?: string; icon?: ReactNode; onOpen?: () => void }) {
  return <a className="row" href={`#${to}`} onClick={onOpen}>
    {icon && <span className="tile-icon">{icon}</span>}
    <span className="row-copy"><strong>{title}</strong>{meta && <small>{meta}</small>}</span>
    {status && <Badge variant="secondary">{status}</Badge>}<ChevronRight size={17} className="chevron" />
  </a>;
}
export function RecordPreview({ to, title, meta, place, at, language, status }: {
  to: string; title: string; meta: string; place?: string; at?: string; language: Language; status: string;
}) {
  return <a className="record-preview" href={`#${to}`}>
    <p className="record-preview-meta">{meta}</p>
    <h2 className="record-preview-title">{title}</h2>
    {place && <p className="record-preview-detail"><MapPin size={16} aria-hidden="true" />{place}</p>}
    <p className="record-preview-detail"><Clock size={16} aria-hidden="true" />
      {at ? <time dateTime={at}>{dateLabel(at, language)}</time> : "Дата создания неизвестна"}
    </p>
    <Badge variant="secondary">{status}</Badge>
    <ChevronRight className="record-preview-arrow" size={19} aria-hidden="true" />
  </a>;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>;
}
export function Select({ id, name, options, value, defaultValue, onChange, placeholder = "Выберите", required = true, disabled }: {
  options: readonly (string | { id: string; label: string })[];
  id?: string; name?: string; value?: string; defaultValue?: string;
  onChange?: (value: string) => void; placeholder?: string | null; required?: boolean; disabled?: boolean;
}) {
  return <span className="select-control">
    <select id={id} name={name} required={required} disabled={disabled} value={value} defaultValue={defaultValue} onChange={e => onChange?.(e.target.value)}>
      {placeholder !== null && <option value="" disabled={required}>{placeholder}</option>}
      {options.map(option => {
        const { id, label } = typeof option === "string" ? { id: option, label: option } : option;
        return <option key={id} value={id}>{label}</option>;
      })}
    </select>
    <ChevronDown size={16} aria-hidden="true" />
  </span>;
}
export function Scope({ archive, setArchive }: { archive: boolean; setArchive: (value: boolean) => void }) {
  return <div className="segments" aria-label="Список">
    <button type="button" aria-pressed={!archive} onClick={() => setArchive(false)}>Активные</button>
    <button type="button" aria-pressed={archive} onClick={() => setArchive(true)}>Архив</button>
  </div>;
}
function FileLink({ item }: { item: Attachment }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(item.file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [item.file]);
  return url ? <a className="file-link" href={url} download={item.name}><File size={17} />{item.name}</a> : item.name;
}
export function Files({ items, change, accept, limit = 10, media = false }: {
  items: Attachment[]; change?: (files: Attachment[]) => void; accept?: string; limit?: number; media?: boolean;
}) {
  const [error, setError] = useState("");
  function attach(e: ChangeEvent<HTMLInputElement>) {
    const added = Array.from(e.currentTarget.files ?? []);
    const imagesOnly = e.currentTarget.accept === "image/*";
    e.currentTarget.value = "";
    if (!added.length || !change) return;
    if (added.some(file => file.size > 20 * 1024 * 1024 || (imagesOnly && !file.type.startsWith("image/")))) {
      setError(imagesOnly ? "Выберите изображение до 20 МБ." : "Размер каждого файла — до 20 МБ.");
      return;
    }
    if (items.length + added.length > limit) {
      setError(`Можно приложить до ${limit} файлов.`);
      return;
    }
    setError("");
    change([...items, ...added.map(file => ({ id: newId(), name: file.name, file }))]);
  }
  const fileLabel = limit === 1 ? "Выбрать фото" : "Прикрепить файлы";
  return <div className="files">
    {items.length > 0 && <ul>{items.map(item => <li key={item.id}>
      <FileLink item={item} />
      {change && <Button type="button" size="icon" variant="ghost" aria-label={`Убрать ${item.name}`} onClick={() => change(items.filter(file => file.id !== item.id))}><X size={16} /></Button>}
    </li>)}</ul>}
    {change && items.length < limit && <div className={media ? "file-picker-actions" : undefined}>
      {media && <>
        <label className="file-picker"><Camera size={16} aria-hidden="true" /> Снять фото
          <input type="file" accept="image/*" capture="environment" onChange={attach} />
        </label>
        <label className="file-picker"><Images size={16} aria-hidden="true" /> Выбрать из галереи
          <input type="file" accept="image/*,video/*" multiple={limit > 1} onChange={attach} />
        </label>
      </>}
      <label className="file-picker"><Paperclip size={16} aria-hidden="true" /> {fileLabel}
        <input type="file" accept={accept} multiple={limit > 1} onChange={attach} />
      </label>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
  </div>;
}
export function Thread({ messages }: { messages: Entry[] }) {
  return messages.length ? <ol className="thread">{messages.map((message, index) =>
    <li key={index}><strong>{message.author}</strong><small>{dateLabel(message.at)}</small>
      <p>{message.text}</p>{message.files && <Files items={message.files} />}
    </li>
  )}</ol> : <p className="muted">Сообщений пока нет.</p>;
}
export function MessageForm({ onSend, label = "Сообщение", submit = "Отправить", attachments = false }: {
  onSend: (text: string, files: Attachment[]) => void; label?: string; submit?: string; attachments?: boolean;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() && !files.length) return;
    onSend(text.trim(), files);
    setText("");
    setFiles([]);
  }
  return <form onSubmit={send}>
    <Field label={label}><Textarea value={text} onChange={e => setText(e.target.value)} maxLength={3000} /></Field>
    {attachments && <Files items={files} change={setFiles} media />}
    <Button disabled={!text.trim() && !files.length}>{submit}</Button>
  </form>;
}
export { Badge, Button, Input, Textarea };
