import { Badge } from "@munar/ui";
import type { ReactNode } from "react";
import { Clock, MapPin, UserRound, ClipboardList, TicketCheck } from "lucide-react";
import { dateText, langText, title, type RecordItem, type Lang } from "./model";

export function DetailHeading({ number, status, children }: { number: string; status: string; children: ReactNode }) {
  return <header className="resident-page-heading worker-request-heading">
    <div><h1>{number}</h1><Badge variant="secondary">{status}</Badge></div>
    {children}
  </header>;
}

export function WorkHeading({ card, task, status, lang }: { card: RecordItem; task?: boolean; status: string; lang: Lang }) {
  const at = card.submitted_at || card.created_at;
  const place = card.work_place || card.location_text;
  const Icon = task ? ClipboardList : TicketCheck;
  return <DetailHeading number={card.number} status={status}>
    <p className="resident-record-time"><Icon size={14} aria-hidden />{title(card, lang)}</p>
    {place && <p className="resident-record-time"><MapPin size={14} aria-hidden />{place}</p>}
    {at && <time className="resident-record-time" dateTime={at}><Clock size={14} aria-hidden />{dateText(at, lang)}</time>}
    {card.assignee_name && <p className="resident-record-time"><UserRound size={14} aria-hidden />{langText(lang, "Исполнитель", "Орындаушы")}: {card.assignee_name}</p>}
  </DetailHeading>;
}

export function ProcessSection({ lang, status, children }: { lang: Lang; status: string; children: ReactNode }) {
  return <section className="worker-process resident-detail-content">
    <div className="worker-process-heading"><h2>{langText(lang, "Сейчас по процессу", "Қазіргі кезең")}</h2><Badge variant="secondary">{status}</Badge></div>
    {children}
  </section>;
}
