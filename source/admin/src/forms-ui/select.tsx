import { ChevronDown, X } from "lucide-react";
import { LoadingPlaceholder, Skeleton } from "@munar/ui";
import RcSelect, { type BaseSelectRef, type SelectProps } from "rc-select";
import { useLayoutEffect, useRef, useState } from "react";
import { useUiSettings } from "../components/ui-settings";
import "./select.css";

export function Select<Value = string, Option extends { value?: unknown; label?: React.ReactNode } = { value: unknown; label: React.ReactNode }>({
  size, disabled, loading, open, defaultOpen, onDropdownVisibleChange, placement, listHeight,
  notFoundContent = "Ничего не найдено", ...props
}: SelectProps<Value, Option> & { size?: "small" }) {
  const { componentDisabled } = useUiSettings();
  const selectRef = useRef<BaseSelectRef>(null);
  const [internalOpen, setInternalOpen] = useState(defaultOpen ?? false);
  const [space, setSpace] = useState<{ height: number; above: boolean }>();
  const visible = (open ?? internalOpen) && !disabled && !componentDisabled;

  useLayoutEffect(() => {
    if (!visible) return;
    const field = selectRef.current?.nativeElement;
    const view = field?.ownerDocument.defaultView;
    if (!field || !view) return;
    const viewport = view.visualViewport;

    const measure = () => {
      const rect = field.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? (field.ownerDocument.documentElement.clientHeight || view.innerHeight));
      const aboveHeight = rect.top - top;
      const belowHeight = bottom - rect.bottom;
      const above = placement ? placement.startsWith("top") : aboveHeight > belowHeight;
      // Зазор до поля, рамка и внутренние отступы выпадающего списка.
      const height = Math.max(1, Math.floor((above ? aboveHeight : belowHeight) - 16));
      setSpace(previous => previous?.height === height && previous.above === above ? previous : { height, above });
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure, true);
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure, true);
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
    };
  }, [placement, visible]);

  const alignRight = props.direction === "rtl";
  const viewportPlacement = space?.above
    ? (alignRight ? "topRight" : "topLeft")
    : (alignRight ? "bottomRight" : "bottomLeft");

  return <RcSelect<Value, Option> ref={selectRef} prefixCls="field-select" disabled={disabled || componentDisabled}
    open={open} defaultOpen={defaultOpen}
    onDropdownVisibleChange={nextOpen => {
      setInternalOpen(nextOpen);
      onDropdownVisibleChange?.(nextOpen);
    }}
    placement={placement ?? viewportPlacement} listHeight={space ? Math.min(space.height, listHeight ?? Infinity) : listHeight}
    notFoundContent={loading ? <LoadingPlaceholder compact /> : notFoundContent}
    virtual={(props.options?.length ?? 0) > 200} loading={loading} aria-busy={loading || undefined}
    suffixIcon={loading ? <Skeleton className="h-2 w-4" /> : <ChevronDown aria-hidden />}
    removeIcon={<X aria-label="Убрать"/>} clearIcon={<X aria-label="Очистить"/>}
    getPopupContainer={(trigger: HTMLElement) => trigger.closest<HTMLElement>('[role="dialog"]') ?? trigger.ownerDocument.body}
    {...props} data-size={size} />;
}
