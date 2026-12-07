import { Children, cloneElement, useContext, Fragment, isValidElement, type ReactElement, type ReactNode, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { MobileActionContext } from "./mobile-action-context";
import { Badge } from "@munar/ui";
import { Button } from "./cabinet-button";
import { DetailSection } from "./detail-section";
import type { ProcessGuidance } from "./process-guidance";
import { formatDateTime } from "../lib/format-date";
import "./process-card.css";

export function ProcessOverview({ guidance, state, due, dueLabel = "Срок", participant, participantLabel = "Ответственный", showWaitingFor = true, children }: {
 guidance: ProcessGuidance; state?: string; due?: unknown; dueLabel?: string; participant?: string | null; participantLabel?: string; showWaitingFor?: boolean; children?: ReactNode;
}) {
 const date = due ? new Date(String(due)) : null;
 const deadline = date && !Number.isNaN(date.getTime()) ? formatDateTime(date) : null;
 return <section aria-label="Сейчас по процессу" className="process-overview">
  <div className="process-overview__heading"><h3>Сейчас по процессу</h3>{state && <Badge variant="secondary">{state}</Badge>}</div>
  <strong>{guidance.title}</strong>
  <p>{guidance.description}</p>
  {participant && <span>{participantLabel}: {participant}</span>}
  {(showWaitingFor || deadline) && <div className="flex flex-wrap gap-4">
   {showWaitingFor && <span className="text-muted-foreground">Кто действует дальше: {guidance.waitingFor}</span>}
   {deadline && <span>{dueLabel}: {deadline} (Алматы)</span>}
  </div>}
  {children}
 </section>;
}

// Разворачиваем только фрагменты; обработчики и disabled исходных кнопок сохраняются.
function buttons(children: ReactNode): ReactElement<ComponentProps<typeof Button>>[] {
 return Children.toArray(children).flatMap(child => {
  if (!isValidElement(child)) return [];
  if (child.type === Fragment) return buttons((child.props as {children: ReactNode}).children);
  return child.type === Button ? [child as ReactElement<ComponentProps<typeof Button>>] : [];
 });
}
export function ProcessActions({ primary, children }: {primary?: string; children: ReactNode}) {
 const mobileActionHost = useContext(MobileActionContext);
 const all = buttons(children);
 // Children.toArray экранирует React key; сравниваем исходный суффикс ключа.
 const keyOf = (button: ReactElement) => String(button.key).split("$").at(-1);
 const main = all.find(button => keyOf(button) === primary);
 const remaining = all.filter(button => button !== main);
 if (!all.length) return null;
 return <div className="process-actions">
  <div className="flex flex-wrap gap-2">{main && (mobileActionHost ? createPortal(cloneElement(main, {type:"primary", block:true}), mobileActionHost) : cloneElement(main, {type:"primary"}))}{remaining.map(button => cloneElement(button, {type:"default"}))}</div>
 </div>;
}
export function ProcessHistory({title = "История", children}: {title?: string; children: ReactNode}) {
 return <DetailSection title={title}><details><summary>Показать историю</summary>{children}</details></DetailSection>;
}
