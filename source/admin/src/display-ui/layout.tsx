import { Children, Fragment, isValidElement, type ComponentPropsWithoutRef, type CSSProperties, type Key, type ReactNode } from "react";
import { Card as Surface, CardHeader, CardContent, CardTitle, CardAction } from "@munar/ui";
import { Skeleton } from "./status";

type Gap = number | "small" | "middle" | "large";
function pixels(value: Gap) {
  return typeof value === "number" ? value : { small: 8, middle: 16, large: 24 }[value];
}

interface SpaceProps extends ComponentPropsWithoutRef<"div"> {
  size?: Gap | [Gap, Gap];
  direction?: "horizontal" | "vertical";
  align?: CSSProperties["alignItems"];
  wrap?: boolean;
}

// Each filter in a fragment needs its own flex item so it can wrap independently.
function spaceItems(children: ReactNode): ReactNode {
  return Children.map(children, child => {
    if (child == null || child === false) return null;
    if (isValidElement<{ children: ReactNode }>(child) && child.type === Fragment) {
      return spaceItems(child.props.children);
    }
    return <div data-ui="space-item">{child}</div>;
  });
}

export function Space({ size = "small", direction = "horizontal", align, wrap, style, children, ...props }: SpaceProps) {
  const [x, y] = Array.isArray(size) ? size : [size, size];
  return <div data-ui="space" data-direction={direction} style={{
    columnGap: pixels(x), rowGap: pixels(y), alignItems: align,
    flexWrap: wrap ? "wrap" : undefined, ...style,
  }} {...props}>
    {spaceItems(children)}
  </div>;
}

interface CardProps extends Omit<ComponentPropsWithoutRef<"div">, "title"> {
  title?: ReactNode;
  extra?: ReactNode;
  size?: "small";
  loading?: boolean;
  styles?: Partial<Record<"header" | "body" | "title", CSSProperties>>;
}
export function Card({ title, extra, size, loading, styles, children, className = "", ...props }: CardProps) {
  return <Surface className={`gap-0 py-0 ${className}`} data-density={size} {...props}>
    {(title || extra) && <CardHeader className="cabinet-card-header" style={styles?.header}>
      {title && <CardTitle style={styles?.title}>{title}</CardTitle>}
      {extra && <CardAction>{extra}</CardAction>}
    </CardHeader>}
    <CardContent className="cabinet-card-body" style={styles?.body}>
      {loading ? <Skeleton active /> : children}
    </CardContent>
  </Surface>;
}

interface DescriptionItem { key?: Key; label?: ReactNode; children?: ReactNode }
interface DescriptionsProps {
  items: DescriptionItem[];
  column?: number | { xs?: number; sm?: number; lg?: number };
  layout?: "vertical" | "horizontal";
  size?: "small";
}
export function Descriptions({ items, layout = "horizontal", column = 1, size }: DescriptionsProps) {
  const widths = typeof column === "number" ? { xs: column, sm: column, lg: column } : column;
  const style = { "--cols-xs": widths.xs ?? 1, "--cols-sm": widths.sm ?? widths.xs ?? 1, "--cols-lg": widths.lg ?? widths.sm ?? 1 } as CSSProperties;
  return <dl className="cabinet-descriptions" data-layout={layout} data-density={size} style={style}>
    {items.map(({ key, label, children }, index) => <div key={key ?? index}><dt>{label}</dt><dd>{children}</dd></div>)}
  </dl>;
}
