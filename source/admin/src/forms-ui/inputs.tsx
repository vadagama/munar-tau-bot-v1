import { CheckIcon, ChevronDown, ChevronUp, Search as SearchIcon } from "lucide-react";
import RcInputNumber, { type InputNumberProps } from "rc-input-number";
import { Checkbox as CheckboxPrimitive, Switch as SwitchPrimitive } from "radix-ui";
import {
  forwardRef, useId, useRef, type ComponentProps, type ComponentPropsWithoutRef, type ReactNode,
} from "react";
import { Button, Input as FieldInput, Textarea } from "@munar/ui";
import { useUiSettings } from "../components/ui-settings";

export type InputProps = Omit<ComponentPropsWithoutRef<"input">, "size" | "prefix"> & { suffix?: ReactNode };

function TextInput({ suffix, disabled, className, style, ...props }: InputProps) {
  const { componentDisabled } = useUiSettings();
  const field = <FieldInput {...props} value={"value" in props && props.type !== "file" ? props.value ?? "" : undefined}
    className={suffix ? undefined : className} style={suffix ? undefined : style} disabled={componentDisabled || disabled} />;
  return suffix ? <span className={["field-input-group", className].filter(Boolean).join(" ")} style={style}>{field}{suffix}</span> : field;
}

type TextAreaProps = ComponentPropsWithoutRef<"textarea"> & {
  autoSize?: { minRows: number; maxRows: number };
  showCount?: boolean;
};

const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(input, ref) {
  const { autoSize, showCount, disabled, style, value, rows, ...props } = input;
  const { componentDisabled } = useUiSettings();
  const field = <Textarea ref={ref} {...props} value={"value" in input ? value ?? "" : undefined} rows={rows ?? autoSize?.minRows}
    disabled={componentDisabled || disabled} style={{
      ...(autoSize && { minHeight: `calc(${autoSize.minRows}lh + 1rem)`, maxHeight: `calc(${autoSize.maxRows}lh + 1rem)` }),
      ...style,
    }} />;
  return showCount ? <div>{field}<small>{String(value ?? "").length} / {props.maxLength}</small></div> : field;
});

function Search({ allowClear, onSearch, value, onChange, style, disabled, ...props }: Omit<InputProps, "onSearch"> & {
  allowClear?: boolean;
  onSearch?: (value: string) => void;
}) {
  const { componentDisabled } = useUiSettings();
  const inactive = !!disabled || componentDisabled;
  const ref = useRef<HTMLInputElement>(null);
  // Native search inputs expose the clear affordance and dispatch input events.
  return <span className="field-input-group field-search" style={style}>
    <FieldInput ref={ref} type="search" {...props} value={value} disabled={inactive}
      onChange={event => {
        onChange?.(event);
        if (allowClear && !event.target.value) onSearch?.("");
      }}
      onKeyDown={event => {
        props.onKeyDown?.(event);
        if (!event.defaultPrevented && !event.nativeEvent.isComposing && event.key === "Enter") {
          event.preventDefault();
          onSearch?.(event.currentTarget.value);
        }
      }} />
    <Button type="button" variant="ghost" size="icon-sm" disabled={inactive} aria-label="Найти"
      onClick={() => onSearch?.(ref.current?.value ?? "")}>
      <SearchIcon aria-hidden />
    </Button>
  </span>;
}

export const Input = Object.assign(TextInput, { TextArea, Search });

export function InputNumber({ disabled, ...props }: InputNumberProps<number>) {
  const { componentDisabled } = useUiSettings();
  return <RcInputNumber<number> {...props} prefixCls="field-number" disabled={componentDisabled || disabled}
    inputMode="decimal" upHandler={<ChevronUp aria-hidden />} downHandler={<ChevronDown aria-hidden />} />;
}

type CheckboxProps = Omit<ComponentProps<typeof CheckboxPrimitive.Root>, "onChange"> & { onChange?: (checked: boolean) => void };

function Check({ children, id, onChange, disabled, ...props }: CheckboxProps) {
  const generatedId = useId();
  const { componentDisabled } = useUiSettings();
  const fieldId = id ?? generatedId;
  return <span className="field-check">
    <CheckboxPrimitive.Root {...props} id={fieldId} data-slot="checkbox" disabled={disabled || componentDisabled}
      className="relative size-4 shrink-0 rounded-sm border border-control-border bg-card p-0 shadow-xs focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
      onCheckedChange={value => onChange?.(value === true)}>
      <CheckboxPrimitive.Indicator className="absolute inset-0 grid place-content-center"><CheckIcon aria-hidden /></CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
    {children && <label htmlFor={fieldId}>{children}</label>}
  </span>;
}

function Group({ options, value = [], onChange, id, "aria-labelledby": labelledBy }: {
  options: { value: string; label: ReactNode; disabled?: boolean }[]; value?: string[];
  onChange?: (value: string[]) => void; id?: string; "aria-labelledby"?: string;
}) {
  return <div role="group" id={id} aria-labelledby={labelledBy ?? (id && id + "-label")} className="field-check-group">
    {options.map(option => <Check key={option.value} checked={value.includes(option.value)} disabled={option.disabled}
      onChange={checked => onChange?.(checked ? [...value, option.value] : value.filter(v => v !== option.value))}>
      {option.label}
    </Check>)}
  </div>;
}

export const Checkbox = Object.assign(Check, { Group });

export function Switch({ checked, defaultChecked, onChange, disabled, ...props }:
  Omit<ComponentProps<typeof SwitchPrimitive.Root>, "onChange"> & { onChange?: (value: boolean) => void }) {
  const { componentDisabled } = useUiSettings();
  return <SwitchPrimitive.Root {...props} data-slot="switch" className="field-switch"
    checked={checked} defaultChecked={defaultChecked} onCheckedChange={onChange} disabled={disabled || componentDisabled}>
    <SwitchPrimitive.Thumb data-slot="switch-thumb" />
  </SwitchPrimitive.Root>;
}
