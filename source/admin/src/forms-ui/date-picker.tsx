import { useState, type ComponentProps } from "react";
import dayjs, { type Dayjs } from "dayjs";
import { Input } from "./inputs";

export interface DatePickerProps extends Omit<ComponentProps<typeof Input>, "onChange" | "value" | "defaultValue"> {
  showTime?: boolean;
  format?: string;
  value?: Dayjs | null;
  onChange?: (date: Dayjs | null, formatted: string) => void;
}

function DateControl(input: DatePickerProps) {
  const { showTime, value, onChange, format = "DD.MM.YYYY", ...props } = input;
  const [internal, setInternal] = useState<Dayjs | null>(null);
  const date = "value" in input ? value : internal;
  return <Input {...props} type={showTime ? "datetime-local" : "date"}
    value={date?.format(showTime ? "YYYY-MM-DDTHH:mm" : "YYYY-MM-DD") ?? ""}
    onChange={event => {
      const next = event.target.value ? dayjs(event.target.value) : null;
      setInternal(next);
      onChange?.(next, next?.format(format) ?? "");
    }} />;
}

function RangePicker({ showTime, onChange }: {
  showTime?: boolean;
  onChange?: (range: [Dayjs, Dayjs] | null) => void;
}) {
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null]>([null, null]);
  function update(index: 0 | 1, value: Dayjs | null) {
    const next: typeof range = [...range];
    next[index] = value;
    setRange(next);
    const [start, end] = next;
    if (start && end) onChange?.(end.isBefore(start) ? [end, start] : [start, end]);
    else if (!value) onChange?.(null);
  }
  return <div className="field-range">
    <DateControl showTime={showTime} value={range[0]} aria-label="Начало периода" onChange={date => update(0, date)} />
    <span aria-hidden>—</span>
    <DateControl showTime={showTime} value={range[1]} aria-label="Конец периода" onChange={date => update(1, date)} />
  </div>;
}

export const DatePicker = Object.assign(DateControl, { RangePicker });
