import { useId, type ComponentProps, type FormEvent } from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Textarea } from "@munar/ui";
import { requestStateText } from "../../core/src/locales/requests";

export interface ResidentRequest {
  id: string;
  number: string | null;
  state: string;
  description: string;
  created_at: string;
}

const statusVariants = new Map<string, NonNullable<ComponentProps<typeof Badge>["variant"]>>([
  ["reviewing", "info-light"], ["in_work", "info-light"],
  ["need_clarification", "warning-light"], ["awaiting_confirmation", "warning-light"], ["rework", "warning-light"],
  ["closed", "success-light"], ["rejected", "destructive-light"],
]);

export function ResidentRequestCard({ item, kk }: { item: ResidentRequest; kk: boolean }) {
  return <Card className="min-w-0 gap-3">
    <CardHeader className="flex flex-wrap items-center justify-between gap-2">
      <CardTitle><h2 className="m-0 text-base">{item.number ?? (kk ? "Жоба" : "Черновик")}</h2></CardTitle>
      <Badge variant={statusVariants.get(item.state) ?? "secondary"}>{requestStateText(item.state, kk ? "kk" : "ru")}</Badge>
    </CardHeader>
    <CardContent className="flex flex-col gap-3">
      <p className="m-0 whitespace-pre-wrap break-words">{item.description}</p>
      <time className="text-sm text-muted-foreground" dateTime={item.created_at}>
        {new Intl.DateTimeFormat(kk ? "kk-KZ" : "ru-KZ", { timeZone: "Asia/Almaty" }).format(new Date(item.created_at))}
      </time>
    </CardContent>
  </Card>;
}

interface FormProps {
  kk: boolean;
  busy: boolean;
  location: string;
  description: string;
  setLocation: (value: string) => void;
  setDescription: (value: string) => void;
  onChange: () => void;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => void;
}

export function ResidentRequestForm(props: FormProps) {
  const id = useId();
  const { kk, busy, location, description } = props;
  return <Card><CardContent>
    <form onSubmit={props.onSubmit} onChange={props.onChange} className="flex flex-col gap-5">
      <div className="grid gap-2">
        <Label htmlFor={id + "-location"}>{kk ? "Мекенжай немесе орын" : "Адрес или место"}</Label>
        <Input id={id + "-location"} required disabled={busy} value={location} onChange={e => props.setLocation(e.target.value)} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={id + "-description"}>{kk ? "Не болды?" : "Что произошло?"}</Label>
        <Textarea id={id + "-description"} required disabled={busy} rows={5} value={description} onChange={e => props.setDescription(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !location.trim() || !description.trim()} aria-busy={busy}>{kk ? "Жіберу" : "Отправить"}</Button>
        <Button variant="outline" type="button" disabled={busy} onClick={props.onCancel}>{kk ? "Артқа" : "Назад"}</Button>
      </div>
    </form>
  </CardContent></Card>;
}
