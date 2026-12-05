import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import FieldForm, { Field, type FormProps } from "rc-field-form";
import type { FieldProps } from "rc-field-form/lib/Field";
import { Label } from "@munar/ui";
import { UiSettingsProvider, useUiSettings } from "../components/ui-settings";
import "./forms.css";

export type { FormInstance } from "rc-field-form";

function CabinetForm<Values = Record<string, unknown>>({
  layout: _layout, disabled, children, ...props
}: FormProps<Values> & { layout?: "vertical"; disabled?: boolean }) {
  const parent = useUiSettings();
  return <UiSettingsProvider componentDisabled={disabled ?? parent.componentDisabled}>
    <FieldForm<Values> {...props} id={props.name} className="cabinet-form" noValidate
      validateMessages={{ required: "Заполните поле", whitespace: "Введите текст" }}>
      {children}
    </FieldForm>
  </UiSettingsProvider>;
}

type ItemProps = Omit<FieldProps, "children"> & {
  label?: ReactNode;
  extra?: ReactNode;
  children?: ReactNode | (() => ReactNode);
  hidden?: boolean;
  noStyle?: boolean;
  required?: boolean;
};

function ErrorList({ errors = [] }: { errors?: ReactNode[] }) {
  return errors.length > 0 ? <div role="alert" className="field-errors">
    {errors.map((error, index) => <div key={index}>{error}</div>)}
  </div> : null;
}

function Item({ label, extra, children, hidden, noStyle, required, ...field }: ItemProps) {
  const generatedId = useId();
  const child = isValidElement<Record<string, unknown>>(children) ? children : undefined;
  const id = String(child?.props.id ?? generatedId);
  const isRequired = required || field.rules?.some(rule => typeof rule === "object" && "required" in rule && rule.required);

  function frame(content: ReactNode, errors: string[] = []) {
    if (noStyle) return content;
    return <div className="cabinet-field" hidden={hidden} data-invalid={!!errors.length || undefined}>
      {label != null && <Label id={id + "-label"} htmlFor={id} className={isRequired ? "field-required" : undefined}>{label}</Label>}
      {content}
      {extra && <small id={id + "-hint"}>{extra}</small>}
      {!!errors.length && <div id={id + "-error"}><ErrorList errors={errors}/></div>}
    </div>;
  }

  if (typeof children === "function") return <Field {...field}>{() => children()}</Field>;
  const props = { id, "aria-required": isRequired || undefined, "aria-describedby": extra ? id + "-hint" : undefined };
  if (field.name === undefined) return <>{frame(child ? cloneElement(child, props) : children)}</>;
  return <Field {...field}>{(control, meta) => {
    if (!child) return frame(children);
    const bound: Record<string, unknown> = { ...child.props, ...props, ...control };
    if ("checked" in control) bound.checked = control.checked ?? false;
    for (const key of Object.keys(control)) {
      if (typeof control[key] === "function" && typeof child.props[key] === "function") {
        const handler = child.props[key] as (...args: unknown[]) => void;
        bound[key] = (...args: unknown[]) => { control[key](...args); handler(...args); };
      }
    }
    if (meta.errors.length) {
      bound["aria-invalid"] = true;
      bound["aria-describedby"] = [props["aria-describedby"], id + "-error"].filter(Boolean).join(" ");
    }
    return frame(cloneElement(child as ReactElement<Record<string, unknown>>, bound), meta.errors);
  }}</Field>;
}

export const Form = Object.assign(CabinetForm, {
  Item, List: FieldForm.List, ErrorList, useForm: FieldForm.useForm, useWatch: FieldForm.useWatch,
});
