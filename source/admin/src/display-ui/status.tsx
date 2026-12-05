import { useState, type ComponentProps, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from "react";
import {
  Alert as Notice, AlertTitle, AlertDescription, Badge as Pill, Button,
  Skeleton as Placeholder,
} from "@munar/ui";

export function Spin({ size, ...props }: ComponentPropsWithoutRef<"span"> & { size?: "small" | "large" }) {
  return <span role="status" aria-label="Загрузка" data-ui="spinner" data-size={size} {...props} />;
}

export function Skeleton({ active = false }: { active?: boolean }) {
  return <div role="status" aria-label="Загрузка" className="cabinet-placeholder" data-active={active}>
    <Placeholder className="h-4 w-2/5" /><Placeholder className="h-3 w-full" /><Placeholder className="h-3 w-3/4" />
  </div>;
}

interface AlertProps extends ComponentPropsWithoutRef<"div"> {
  type?: "info" | "success" | "warning" | "error";
  message: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  showIcon?: boolean;
  closable?: boolean;
  onClose?: () => void;
}

const noticeIcons = { info: "ⓘ", success: "✓", warning: "⚠", error: "!" };
export function Alert({ type = "info", message, description, action, showIcon, closable, onClose, className = "", ...props }: AlertProps) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return <Notice variant={type === "error" ? "destructive" : type} data-tone={type} className={`cabinet-notice ${className}`} {...props}>
    {showIcon && <span aria-hidden="true" className="cabinet-notice-icon">{noticeIcons[type]}</span>}
    <div className="cabinet-notice-content">
      <AlertTitle className="block tracking-normal">{message}</AlertTitle>
      {description && <AlertDescription className="mt-1 block">{description}</AlertDescription>}
    </div>
    {(action || closable) && <div className="cabinet-notice-actions">
      {action}
      {closable && <Button size="icon-sm" variant="ghost" aria-label="Закрыть уведомление" type="button" onClick={() => {
        setDismissed(true); onClose?.();
      }}>×</Button>}
    </div>}
  </Notice>;
}

interface TagProps extends Omit<ComponentPropsWithoutRef<"span">, "onClose"> {
  color?: string;
  closable?: boolean;
  onClose?: (event: MouseEvent<HTMLButtonElement>) => void;
}
const tagVariants = new Map<string, NonNullable<ComponentProps<typeof Pill>["variant"]>>([
  ["error", "destructive-light"], ["red", "destructive-light"],
  ["success", "success-light"], ["green", "success-light"],
  ["orange", "warning-light"], ["blue", "info-light"],
]);

export function Tag({ color, children, closable, onClose, ...props }: TagProps) {
  const [removed, setRemoved] = useState(false);
  if (removed) return null;
  const variant = (color && tagVariants.get(color)) || "outline";
  return <Pill variant={variant} data-ui="tag" data-color={color} {...props}>
    {children}
    {closable && <button type="button" className="cabinet-tag-remove"
      aria-label={typeof children === "string" ? `Убрать: ${children}` : "Убрать"}
      onClick={event => {
        event.stopPropagation();
        onClose?.(event);
        if (!event.defaultPrevented) setRemoved(true);
      }}>×</button>}
  </Pill>;
}

export function Badge({ count, overflowCount = 99, showZero, color }: {
  count: number; overflowCount?: number; showZero?: boolean; color?: string;
}) {
  if (!count && !showZero) return null;
  return <Pill variant="secondary" className="tabular-nums" title={String(count)} style={color ? { backgroundColor: color, color: "white" } : undefined}>
    {count > overflowCount ? `${overflowCount}+` : count}
  </Pill>;
}

export function Empty({ description }: { description?: ReactNode }) {
  return <div className="cabinet-empty">{description ?? "Записей нет"}</div>;
}
