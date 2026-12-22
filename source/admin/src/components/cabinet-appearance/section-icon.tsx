import { createContext } from "react";
import {
  Bell, BellOff, BookOpen, Blocks, Building2, CalendarClock, ChartNoAxesCombined, ClipboardCheck,
  ClipboardList, ContactRound, DoorOpen, FileStack, Files, Fingerprint, House,
  Import, Link2, ListChecks, MailPlus, Map, Megaphone, MessagesSquare, Palette,
  PanelsTopLeft, Settings, ShieldAlert, Sparkles, UserRoundCog, UsersRound, Vote,
  Wrench, type LucideIcon,
} from "lucide-react";

export const CabinetSectionContext = createContext<string | null>(null);

export const cabinetSections = {
  "/guide": { label: "Руководство", icon: BookOpen },
  "/": { label: "Главная", icon: House },
  "/work": { label: "Мои задания", icon: ListChecks },
  "/access-applications": { label: "Заявки", icon: DoorOpen },
  "/requests": { label: "Обращения", icon: MessagesSquare },
  "/tasks": { label: "Задания", icon: ClipboardCheck },
  works: { label: "Работы", icon: Wrench },
  "/common-works": { label: "Общие работы", icon: Wrench },
  "/job-templates": { label: "Шаблоны работ", icon: ClipboardList },
  "/incidents": { label: "Аварии", icon: ShieldAlert },
  "/publications": { label: "Публикации", icon: Megaphone },
  "/documents": { label: "Документы", icon: Files },
  "/polls": { label: "Опросы", icon: Vote },
  "/initiatives": { label: "Инициативы", icon: Sparkles },
  "/reports": { label: "Отчётность", icon: ChartNoAxesCombined },
  users: { label: "Пользователи", icon: UsersRound },
  "/users/residents": { label: "Жители", icon: UsersRound },
  "/users/staff": { label: "Сотрудники", icon: UserRoundCog },
  "/registrations": { label: "Регистрации", icon: ContactRound },
  "/invites": { label: "Приглашения", icon: MailPlus },
  registry: { label: "Объекты эксплуатации", icon: Building2 },
  "/registry/map": { label: "Карта", icon: Map },
  "/registry/buildings": { label: "Здания", icon: Building2 },
  "/registry/premises": { label: "Помещения", icon: PanelsTopLeft },
  "/registry/connections": { label: "Привязки помещений", icon: Link2 },
  "/registry/phases": { label: "Очереди", icon: Blocks },
  "/registry/barriers": { label: "Ограждения", icon: DoorOpen },
  notifications: { label: "Уведомления", icon: Bell },
  "/notifications/preferences": { label: "Мои настройки", icon: Bell },
  "/notifications/failures": { label: "Ошибки доставки", icon: BellOff },
  "/audit": { label: "Журнал действий", icon: Fingerprint },
  settings: { label: "Настройки", icon: Settings },
  "/settings/appearance": { label: "Внешний вид", icon: Palette },
  "/registry-import": { label: "Импорт и экспорт", icon: Import },
  "/settings/requests": { label: "Настройки обращений", icon: Settings },
  "/settings/access-applications": { label: "Настройки заявок", icon: Settings },
  "/settings/assistant": { label: "AI-ассистент", icon: Sparkles },
  "/time-rules": { label: "Регламенты", icon: CalendarClock },
  "/templates": { label: "Шаблоны сообщений", icon: FileStack },
  "/emulation": { label: "Эмуляция ролей (пилот)", icon: UserRoundCog },
} satisfies Record<string, { label: string; icon: LucideIcon }>;

export function cabinetSection(path: string) {
  if (path === "/tasks/mine") return "/tasks";
  if (path.startsWith("/access-applications/")) return "/access-applications";
  return path;
}

export function SectionIcon({ section }: { section: string }) {
  if (!Object.hasOwn(cabinetSections, section)) return null;
  const Icon = cabinetSections[section as keyof typeof cabinetSections].icon;
  return <span className="cabinet-section-icon" aria-hidden="true"><Icon strokeWidth={1.8} /></span>;
}
