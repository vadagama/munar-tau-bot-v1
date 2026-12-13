import { Card, CardContent, CardHeader, Skeleton } from "@munar/ui";
import { BrandLogo } from "../../admin/src/components/brand-logo";
import { ArrowLeft, ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { Lang } from "./premises-model";

export function ResidentBack({ lang, href, onClick, disabled }: {
  lang: Lang;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const content = <><ArrowLeft size={18} aria-hidden="true" />{lang === "kk" ? "Артқа" : "Назад"}</>;
  return href ? <a className="resident-back" href={href}>{content}</a>
    : <button className="resident-back" type="button" onClick={onClick} disabled={disabled}>{content}</button>;
}

export function ResidentStartup({ lang }: { lang: Lang }) {
  return <main className="login">
    <Card className="w-full max-w-sm text-center">
      <CardHeader className="justify-items-center">
        <BrandLogo size={32} caption={lang === "kk" ? "Мүлік иелерінің бірлестігі" : true} layout="stacked" />
      </CardHeader>
      <CardContent className="grid justify-items-center gap-4">
        <p className="m-0 text-muted-foreground" role="status">
          {lang === "kk" ? "Тұрғын кабинеті жүктелуде…" : "Загружаем кабинет жителя…"}
        </p>
        <Skeleton className="h-2 w-2/5" />
      </CardContent>
    </Card>
  </main>;
}

export function ResidentHeading({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return <header className="resident-page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {action}
  </header>;
}

export function ResidentLink({ href, icon: Icon, title, detail, badge, onClick }: {
  href: string;
  icon: LucideIcon;
  title: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
  onClick?: ComponentProps<"a">["onClick"];
}) {
  return <a className="resident-shortcut" href={href} onClick={onClick}>
    <span className="resident-shortcut-icon"><Icon size={18} aria-hidden="true" /></span>
    <span className="resident-shortcut-copy"><strong>{title}</strong>{detail && <small>{detail}</small>}</span>
    {badge}
    <ChevronRight className="resident-shortcut-arrow" size={16} aria-hidden="true" />
  </a>;
}

export function ResidentSelect(props: ComponentProps<"select">) {
  return <span className="resident-select">
    <select {...props} />
    <ChevronDown size={16} aria-hidden="true" />
  </span>;
}

export function ResidentSegments<T extends string>({ label, options, value, onChange, disabled }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return <div className="resident-segments" role="group" aria-label={label}>
    {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key}
      disabled={disabled} onClick={() => onChange(key)}>{text}</button>)}
  </div>;
}

export function ResidentArchive({ lang, archive, onChange }: { lang: Lang; archive: boolean; onChange: (value: boolean) => void }) {
  const kk = lang === "kk";
  return <ResidentSegments label={kk ? "Тізім" : "Список"} value={archive ? "archive" : "active"}
    options={[["active", kk ? "Белсенді" : "Активные"], ["archive", kk ? "Мұрағат" : "Архив"]]}
    onChange={value => onChange(value === "archive")} />;
}
