import { useId } from "react";
import { CalendarInput, type InputProps } from "../forms-ui";

type FilterDateProps = Pick<InputProps, "aria-label" | "style" | "title"> & {
  label: string;
  value: string;
  onChange: (date: string) => void;
};

export function FilterDate({ label, style, ...props }: FilterDateProps) {
  const id = useId();
  return <div className="list-filter-date" style={style}>
    <label htmlFor={id}>{label}</label>
    <CalendarInput {...props} id={id} calendarLabel={label} preserveValueWhileTyping />
  </div>;
}
