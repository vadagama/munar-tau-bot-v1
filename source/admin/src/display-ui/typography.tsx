import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from "react";

type TextStyle = "secondary" | "success" | "warning" | "danger";
interface TextProps extends ComponentPropsWithoutRef<"span"> {
  type?: TextStyle;
  strong?: boolean;
  code?: boolean;
  ellipsis?: boolean | { rows: number };
}

function textStyle(type: TextStyle | undefined, strong: boolean | undefined, ellipsis: TextProps["ellipsis"]): CSSProperties {
  const colors = {
    secondary: "var(--color-muted-foreground)",
    success: "var(--cabinet-success)",
    warning: "var(--cabinet-warning)",
    danger: "var(--color-destructive)",
  };
  return {
    color: type && colors[type],
    fontWeight: strong ? 600 : undefined,
    ...(ellipsis && { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: typeof ellipsis === "object" ? ellipsis.rows : 1, overflow: "hidden" }),
  };
}

function Text({ type, strong, code, ellipsis, style, children, ...props }: TextProps) {
  return <span data-ui="typography" style={{ ...textStyle(type, strong, ellipsis), ...style }} {...props}>
    {code ? <code>{children}</code> : children}
  </span>;
}

function Paragraph({ type, strong, ellipsis, style, children, className = "", ...props }: Omit<TextProps, "code">) {
  return <div data-ui="typography" className={`cabinet-paragraph ${className}`} style={{ ...textStyle(type, strong, ellipsis), ...style }} {...props}>{children}</div>;
}

function Title({ level = 1, ...props }: ComponentPropsWithoutRef<"h1"> & { level?: 1 | 2 | 3 | 4 | 5 | 6 }) {
  const Heading = `h${level}` as const;
  return <Heading data-ui="typography" {...props} />;
}

function Link({ href, children, ...props }: ComponentPropsWithoutRef<"a"> & { children?: ReactNode }) {
  return href ? <a href={href} data-ui="typography" {...props}>{children}</a> : <span data-ui="typography">{children}</span>;
}

export const Typography = { Text, Paragraph, Title, Link };
