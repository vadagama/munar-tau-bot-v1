import { Accordion, Tabs as TabGroup } from "radix-ui";
import { Children, isValidElement, useEffect, useId, useState, type ComponentProps, type Key, type ReactNode } from "react";
import { Button } from "@munar/ui";

interface MenuItem { key: string; label: ReactNode; children?: MenuItem[] }
export function Menu({items, selectedKeys, defaultSelectedKeys, defaultOpenKeys = [], onClick}: {
  items: MenuItem[]; selectedKeys?: string[]; defaultSelectedKeys?: string[]; defaultOpenKeys?: string[];
  onClick?: (item: {key: string}) => void; theme?: "light"; mode?: "inline";
}) {
  const [open, setOpen] = useState(defaultOpenKeys);
  const [selected, setSelected] = useState(defaultSelectedKeys);
  function group(entries: MenuItem[], level: number) {
    return <ul role="menu" aria-label={level === 0 ? "Меню кабинета" : undefined} className="ui-menu">{entries.map(item => {
      const active = (selectedKeys ?? selected)?.includes(item.key);
      const expanded = open.includes(item.key);
      return <li role="none" key={item.key}>
        <Button type="button" variant={active ? "secondary" : "ghost"} role="menuitem" aria-current={active ? "page" : undefined}
          aria-expanded={item.children ? expanded : undefined} className="ui-menu-link" onClick={() => {
            if (item.children) setOpen(previous => previous.includes(item.key) ? previous.filter(key => key !== item.key) : [...previous, item.key]);
            else { setSelected([item.key]); onClick?.({key:item.key}); }
          }}>{item.label}{item.children && <i className="ui-chevron" aria-hidden />}</Button>
        {item.children && expanded && group(item.children, level + 1)}
      </li>;
    })}</ul>;
  }
  return <nav aria-label="Разделы кабинета" onKeyDown={event => {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 :
      (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
    event.preventDefault(); buttons[next]?.focus();
  }}>{group(items, 0)}</nav>;
}

export function Segmented<T extends string>({options, value, onChange, block, borderless, ...props}: {
  options: {label: ReactNode; value: T}[]; value: T; onChange: (value: T) => void; block?: boolean; borderless?: boolean; "aria-label"?: string;
}) {
  const name = useId();
  return <div role="radiogroup" className="ui-segment" data-block={block || undefined} data-borderless={borderless || undefined} aria-label={props["aria-label"] ?? "Вариант"}>
    {options.map(item => <label key={item.value} data-selected={item.value === value || undefined}>
      <input type="radio" name={name} value={item.value} checked={item.value === value} onChange={() => onChange(item.value)} />
      {item.label}
    </label>)}
  </div>;
}
export function Tabs({items, activeKey, onChange}: {
  items: {key: string; label: ReactNode; children?: ReactNode; forceRender?: boolean}[]; activeKey?: string; onChange?: (key: string) => void;
}) {
  const [initial, select] = useState(items[0]?.key);
  const current = activeKey ?? initial;
  const [visited, setVisited] = useState<string[]>([]);
  useEffect(() => { if (current) setVisited(prev => prev.includes(current) ? prev : [...prev,current]); }, [current]);
  return <TabGroup.Root className="ui-tabs" value={current} onValueChange={key => { select(key); onChange?.(key); }}>
    <TabGroup.List className="ui-tablist">{items.map(item => <TabGroup.Trigger key={item.key} value={item.key}
      onClick={event => { if (event.detail === 0 && item.key !== current) { select(item.key); onChange?.(item.key); } }}>
      {item.label}</TabGroup.Trigger>)}</TabGroup.List>
    {items.map(item => item.children != null && (item.forceRender || item.key === current || visited.includes(item.key)) &&
      <TabGroup.Content key={item.key} forceMount hidden={item.key !== current} value={item.key}>{item.children}</TabGroup.Content>)}
  </TabGroup.Root>;
}
export function Collapse({items, defaultActiveKey, className, ghost}: {
  items: {key: Key; label: ReactNode; children: ReactNode}[]; defaultActiveKey?: Key | Key[]; className?: string; ghost?: boolean;
}) {
  const initial = defaultActiveKey == null ? [] : Array.isArray(defaultActiveKey) ? defaultActiveKey : [defaultActiveKey];
  return <Accordion.Root className={["ui-accordion",className].filter(Boolean).join(" ")} data-ghost={ghost || undefined} type="multiple" defaultValue={initial.map(String)}>
    {items.map(item => <Accordion.Item key={item.key} value={String(item.key)}>
      <Accordion.Header><Accordion.Trigger>{item.label}<i className="ui-chevron" aria-hidden /></Accordion.Trigger></Accordion.Header>
      <Accordion.Content className="ui-accordion-content">{item.children}</Accordion.Content>
    </Accordion.Item>)}
  </Accordion.Root>;
}

function Sider({children, width, collapsedWidth = 0, breakpoint, onBreakpoint, collapsed, onCollapse, style, className}: ComponentProps<"aside"> & {
  theme?: "light"; width?: number; collapsedWidth?: number; breakpoint?: "lg"; collapsed?: boolean;
  onBreakpoint?: (narrow: boolean) => void; onCollapse?: (collapsed: boolean) => void;
}) {
  useEffect(() => {
    if (!breakpoint) return;
    const media = window.matchMedia("(max-width: 991px)");
    const match = () => { onBreakpoint?.(media.matches); onCollapse?.(media.matches); };
    match(); media.addEventListener("change", match); return () => media.removeEventListener("change", match);
  }, [breakpoint, onBreakpoint, onCollapse]);
  return <aside className={["ui-sidebar", className].filter(Boolean).join(" ")} style={{width:collapsed ? collapsedWidth : width, ...style}} hidden={collapsed && !collapsedWidth}>{children}</aside>;
}
export function Layout({children, ...props}: ComponentProps<"div">) {
  const sidebar = Children.toArray(children).some(child => isValidElement(child) && child.type === Sider);
  return <div {...props} className={sidebar ? "ui-layout ui-layout-sidebar" : "ui-layout"}>{children}</div>;
}
Layout.Sider = Sider;
Layout.Header = function Header(props: ComponentProps<"header">) { return <header {...props} />; };
Layout.Content = function Content(props: ComponentProps<"main">) { return <main {...props} />; };

export function Row({children, gutter = [16,16]}: {children: ReactNode; gutter?: [number,number]}) {
  return <div className="ui-grid" style={{columnGap:gutter[0],rowGap:gutter[1]}}>{children}</div>;
}
export function Col({children}: {children: ReactNode; xs?: number; lg?: number}) { return <div>{children}</div>; }
export function Statistic({title,value}: {title: ReactNode; value: ReactNode}) {
  return <dl className="ui-stat"><dt>{title}</dt><dd>{value}</dd></dl>;
}
export function Timeline({items}: {items:{key:Key; color?:string; children:ReactNode}[]}) {
  return <ol className="ui-timeline">{items.map(item => <li key={item.key} data-tone={item.color}>{item.children}</li>)}</ol>;
}
