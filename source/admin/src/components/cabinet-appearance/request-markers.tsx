import { ChevronsUp, CircleDot, Clock3, Hammer, MessageCircleQuestionMark, MessageSquareWarning, Siren, TriangleAlert } from "lucide-react";
import "./request-markers.css";

const requestKinds = {
  request: { label: "Заявка на работу", icon: Hammer },
  question: { label: "Вопрос", icon: MessageCircleQuestionMark },
  complaint: { label: "Жалоба", icon: MessageSquareWarning },
  emergency: { label: "Экстренная ситуация", icon: Siren },
};

const requestUrgencies = {
  low: { label: "Низкая срочность", icon: Clock3 },
  normal: { label: "Обычная срочность", icon: CircleDot },
  high: { label: "Высокая срочность", icon: ChevronsUp },
  critical: { label: "Критическая срочность", icon: TriangleAlert },
};

export const REQUEST_KINDS = Object.entries(requestKinds).map(([value, kind]) => ({ value, label: kind.label }));
export const REQUEST_URGENCIES = Object.entries(requestUrgencies).map(([value, urgency]) => ({ value, label: urgency.label }));

export function RequestKind({ value, iconOnly = false }: { value: unknown; iconOnly?: boolean }) {
  const key = String(value ?? "");
  if (!Object.hasOwn(requestKinds, key)) return <>{key || "—"}</>;
  const { label, icon: Icon } = requestKinds[key as keyof typeof requestKinds];
  return <span className="request-kind" data-kind={key} role={iconOnly ? "img" : undefined}
    aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}>
    <Icon aria-hidden="true" />{!iconOnly && label}
  </span>;
}

export function RequestUrgency({ value }: { value: unknown }) {
  const key = String(value ?? "normal");
  if (!Object.hasOwn(requestUrgencies, key)) return <>{key || "—"}</>;
  const { label, icon: Icon } = requestUrgencies[key as keyof typeof requestUrgencies];
  return <span className="request-urgency" data-urgency={key}><Icon aria-hidden="true" />{label}</span>;
}
