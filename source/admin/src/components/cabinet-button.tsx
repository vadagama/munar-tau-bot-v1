import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useUiSettings } from "./ui-settings";
import { Button as UiButton, Skeleton } from "@munar/ui";

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  type?: "primary" | "default" | "text" | "link" | "dashed";
  htmlType?: ButtonHTMLAttributes<HTMLButtonElement>["type"];
  size?: "small" | "large" | "icon";
  block?: boolean;
  danger?: boolean;
  loading?: boolean;
  href?: string;
  icon?: ReactNode;
}

// The existing form provider can disable a whole editor while a write is pending.
export const Button = forwardRef<HTMLButtonElement, Props>(function CabinetButton({
  type = "default", htmlType = "button", size, block, danger, disabled, loading,
  href, icon, children, className, ...props
}, ref) {
  const { componentDisabled } = useUiSettings();
  const inactive = disabled || componentDisabled || loading;
  const variant = danger ? "destructive" : type === "primary" ? "default" :
    type === "link" ? "link" : type === "text" ? "ghost" : "outline";
  const appearance = {
    variant,
    size: size === "small" ? "sm" : size === "large" ? "lg" : size === "icon" ? "icon-sm" : "default",
    className: [block && "w-full", type === "dashed" && "border-dashed", className].filter(Boolean).join(" "),
  } as const;
  const label = children == null ? null : <span>{children}</span>;
  if (href && !inactive) {
    return <UiButton asChild {...appearance}><a href={href}
      aria-label={props["aria-label"]} title={props.title} style={props.style}>{icon}{label}</a></UiButton>;
  }
  return <UiButton {...props} {...appearance} ref={ref} type={htmlType} disabled={inactive} aria-busy={loading || undefined}>
    {loading ? <Skeleton className="h-2 w-4 shrink-0 bg-border" /> : icon}{label}
  </UiButton>;
});
