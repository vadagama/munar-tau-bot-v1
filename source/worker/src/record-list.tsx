import { WorkerSelect } from "./worker-select";
import { BackLink } from "./back-link";
import { ChevronRight, Clock, ListFilter, Search } from "lucide-react";
import { Badge, Button, Input } from "@munar/ui";
import { useState } from "react";
import { requestStateText } from "../../core/src/locales/requests";
import { TASK_STATE_TEXT } from "../../core/src/locales/tasks";
import { applicationKinds, stateText, title, type Kind, dateText, finished, langText, readStore, writeStore, type Lang, type RecordItem } from "./model";

const kinds: Record<string, [string, string]> = {
  request: ["Заявка на работу", "Жұмысқа өтініш"], question: ["Вопрос", "Сұрақ"],
  complaint: ["Жалоба", "Шағым"], emergency: ["Экстренная ситуация", "Шұғыл жағдай"],
};
const variants = {
  in_progress: "info-light", accepted_admin: "success-light", on_review: "warning-light",
  reviewing: "info-light", in_work: "info-light", need_clarification: "warning-light",
  awaiting_confirmation: "warning-light", rework: "warning-light", closed: "success-light",
  rejected: "destructive-light",
} as const;

export function RecordList({ section, heading, archive, changeArchive, rows, search, setSearch, lang, storage, next }: {
  section: Kind; heading: string; archive: boolean; changeArchive: (value: boolean) => void;
  rows?: RecordItem[]; search: string; setSearch: (value: string) => void; lang: Lang; storage: string; next?: string;
}) {
  const t = (ru: string, kk: string) => langText(lang, ru, kk);
  const requests = section === "requests";
  const tasks = section === "tasks";
  const tabKey = storage + (requests ? ":request-tab" : ":task-tab");
  const [savedTab, setTab] = useState(() => readStore<string>(tabKey, "active"));
  const archived = section === "applications" ? archive : savedTab === "archive";
  const [filters, setFilters] = useState(false);
  const [kind, setKind] = useState("");
  const filterLabel = tasks ? t("Статус задания", "Тапсырма күйі") : requests
    ? t("Вид обращения", "Өтініш түрі") : t("Вид заявки", "Өтінім түрі");
  const options = tasks ? Object.entries(TASK_STATE_TEXT).map(([id, labels]) => [id, labels[lang]])
    : Object.entries(requests ? kinds : applicationKinds).map(([id, labels]) => [id, t(...labels)]);
  const visible = rows?.filter(row =>
    (!kind || (tasks ? row.state : row.kind) === kind) &&
    (section === "applications" || finished.has(row.state) === archived));
  function switchTab(key: string) {
    if (section === "applications") changeArchive(key === "archive");
    else { setTab(key); writeStore(tabKey, key); }
  }
  return <>
    <BackLink href="#home">{t("Главная", "Басты бет")}</BackLink>
    <header className="resident-page-heading"><h1>{heading}</h1>
      <p>{requests ? t("Статусы, переписка и результаты работ", "Күйлер, хат алмасу және жұмыс нәтижелері") : tasks ? t("Исполнение, сроки и отчёты", "Орындау, мерзімдер және есептер") : t("Проезд, пропуска и клининг", "Көлік өткізу, рұқсатнамалар және тазалау")}</p>
    </header>
    <div className="resident-segments" role="group" aria-label={heading}>
      {Object.entries({ active: t("Активные", "Белсенді"), archive: t("Архив", "Мұрағат") }).map(([key, label]) =>
        <button key={key} aria-pressed={archived === (key === "archive")} onClick={() => switchTab(key)}>{label}</button>)}
    </div>
    <div className="resident-search"><label><Search size={18} aria-hidden />
      <Input type="search" aria-label={t("Поиск", "Іздеу")} placeholder={requests ? t("Номер, описание или инициатор", "Нөмірі, сипаттамасы немесе бастамашысы") : t("Номер или название", "Нөмірі немесе атауы")} value={search} onChange={e => setSearch(e.target.value)} />
    </label><Button variant="outline" size="icon" aria-label={filterLabel} aria-expanded={filters} onClick={() => setFilters(!filters)}><ListFilter size={18} /></Button></div>
    {filters && <label>{filterLabel}<WorkerSelect value={kind} onChange={e => setKind(e.target.value)}>
      <option value="">{tasks ? t("Все статусы", "Барлық күйлер") : t("Все виды", "Барлық түрлер")}</option>
      {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </WorkerSelect></label>}
    {visible?.map(row => {
      const at = row.submitted_at || row.created_at;
      const meta = requests ? kinds[row.kind ?? ""]?.[lang === "kk" ? 1 : 0] : row.assignee_name;
      return <a key={row.id} className="resident-record" href={`#${section}/${row.id}`}>
        <p>{[row.number, meta].filter(Boolean).join(" · ")}</p>
        <h2>{requests ? row.description || row.title : title(row, lang)}</h2>
        {at && <p className="resident-record-time"><Clock size={15} aria-hidden /><time dateTime={at}>{dateText(at, lang)}</time></p>}
        <Badge variant={variants[row.state as keyof typeof variants] ?? "secondary"}>{requests ? requestStateText(row.state, lang) : stateText(row, section, lang)}</Badge>
        <ChevronRight className="resident-record-arrow" size={18} aria-hidden />
      </a>;
    })}
    {visible?.length === 0 && <p>{next ? t("На этой странице записей по фильтру нет", "Бұл бетте сүзгіге сәйкес өтініштер жоқ") : t("Записей нет", "Жазбалар жоқ")}</p>}
  </>;
}
