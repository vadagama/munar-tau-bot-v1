import { ChevronDown, LoaderCircle, X } from "lucide-react";
import RcSelect, { type SelectProps } from "rc-select";
import { useUiSettings } from "../components/ui-settings";
import "./select.css";

export function Select<Value = string, Option extends { value?: unknown; label?: React.ReactNode } = { value: unknown; label: React.ReactNode }>({
  size, disabled, loading, ...props
}: SelectProps<Value, Option> & { size?: "small" }) {
  const { componentDisabled } = useUiSettings();
  return <RcSelect<Value, Option> prefixCls="field-select" disabled={disabled || componentDisabled}
    notFoundContent="Ничего не найдено" virtual={(props.options?.length ?? 0) > 200} loading={loading}
    suffixIcon={loading ? <LoaderCircle className="animate-spin" size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
    removeIcon={<X size={14} aria-label="Убрать"/>} clearIcon={<X size={14} aria-label="Очистить"/>}
    getPopupContainer={(trigger: HTMLElement) => trigger.closest<HTMLElement>('[role="dialog"]') ?? trigger.ownerDocument.body}
    {...props} data-size={size} />;
}
