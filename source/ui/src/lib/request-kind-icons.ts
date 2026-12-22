import { Hammer, MessageCircleQuestionMark, MessageSquareWarning, Siren, type LucideIcon } from "lucide-react";

export const requestKindIcons: ReadonlyMap<string, LucideIcon> = new Map([
  ["request", Hammer],
  ["question", MessageCircleQuestionMark],
  ["complaint", MessageSquareWarning],
  ["emergency", Siren],
]);
