import { createContext, useContext, useEffect, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Input } from "../forms-ui";
import { useMobile } from "../lib/use-mobile";
import { TableSettingsContext } from "./table-settings-context";

export const PageControlsContext = createContext<{
  searchTarget: HTMLDivElement | null;
  sortTarget: HTMLDivElement | null;
  sortOwner?: string;
  registerSort: (id: string) => () => void;
} | null>(null);

/** Поиск остаётся доступным, даже когда мобильные фильтры свёрнуты. */
export function PageSearch(props: ComponentProps<typeof Input.Search>) {
  const host = useContext(PageControlsContext);
  const mobile = useMobile();
  const input = <Input.Search {...props} />;
  return mobile && host ? host.searchTarget && createPortal(input, host.searchTarget) : input;
}

export function TableSettings({ children, placement = "inline" }: {
  children: ReactNode;
  placement?: "page" | "inline";
}) {
  const host = useContext(TableSettingsContext);
  const mobile = useMobile();
  const register = placement === "page" && !mobile ? host?.register : undefined;
  useEffect(() => register?.(), [register]);
  if (mobile) return null;
  if (register && host) return host.target && createPortal(children, host.target);
  return <div className="table-settings-toolbar">{children}</div>;
}

export function FilterSortSummary() {
  return <summary>Фильтры и сортировка</summary>;
}
