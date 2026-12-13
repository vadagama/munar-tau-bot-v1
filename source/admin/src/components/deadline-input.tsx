import { Space } from "../display-ui";
import { CalendarInput, DatePicker } from "../forms-ui";
import { Button } from "./cabinet-button";
import type { CalendarInputProps, DatePickerProps } from "../forms-ui";
import dayjs, { type Dayjs } from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
dayjs.extend(utc);
dayjs.extend(timezone);

const deadlinePresets = [
  { label: "час", amount: 1, unit: "hour" },
  { label: "2 часа", amount: 2, unit: "hour" },
  { label: "3 часа", amount: 3, unit: "hour" },
  { label: "6 часов", amount: 6, unit: "hour" },
  { label: "12 часов", amount: 12, unit: "hour" },
  { label: "сутки", amount: 24, unit: "hour" },
  { label: "неделя", amount: 168, unit: "hour" },
  { label: "месяц", amount: 1, unit: "month" },
] as const;

export type DateTimePreset = { label: string; amount: number; unit: "minute" | "hour" | "month" };

export function DateTimePresets({
  onSelect, disabled, timeZone, presets = deadlinePresets, label = "Шаблоны срока",
}: {
  onSelect: (date: Dayjs) => void;
  timeZone?: string;
  disabled?: boolean;
  presets?: readonly DateTimePreset[];
  label?: string;
}) {
  return (
    <Space
      wrap
      size={[8, 8]}
      style={{ marginTop: 8 }}
      role="group"
      aria-label={label}
    >
      {presets.map(({ label, amount, unit }) => (
        <Button
          key={label}
          size="small"
          htmlType="button"
          disabled={disabled}
          onClick={() => onSelect((timeZone ? dayjs().tz(timeZone) : dayjs()).add(amount, unit))}
        >
          {label}
        </Button>
      ))}
    </Space>
  );
}

type DeadlineInputProps = Omit<CalendarInputProps, "showTime">;

/** Emits ordinary form changes so validation and dirty tracking also run for presets. */
export function DeadlineInput({
  value, onChange, disabled, ...props
}: DeadlineInputProps) {
  return (
    <div>
      <CalendarInput
        {...props}
        showTime
        value={value ?? ""}
        disabled={disabled}
        onChange={onChange}
      />
      <DateTimePresets
        disabled={disabled}
        onSelect={(date) => onChange?.(date.format("YYYY-MM-DDTHH:mm"))}
      />
    </div>
  );
}

export function DeadlineDatePicker({ onChange, disabled, timeZone, ...props }: DatePickerProps & { timeZone?: string }) {
  return (
    <div>
      <DatePicker {...props} onChange={onChange} disabled={disabled} />
      <DateTimePresets
        disabled={disabled === true}
        timeZone={timeZone}
        onSelect={(date) => onChange?.(date, date.format("DD.MM.YYYY HH:mm"))}
      />
    </div>
  );
}
