import { useState } from "react";
import dayjs from "dayjs";
import { CalendarDays } from "lucide-react";
import { Button, Calendar, Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@munar/ui";
import { useUiSettings } from "../components/ui-settings";
import { Input, type InputProps } from "./inputs";

const DATE_FORMAT = "YYYY-MM-DD";
const DATETIME_FORMAT = "YYYY-MM-DDTHH:mm";
const COMPACT_DATETIME = /^((?:\d{2}\.\d{2}\.\d{4}[ ,]+|\d{4}-\d{2}-\d{2}[ T])\d{2})(\d{2})$/;
const EMPTY_TIME = "__:__";
const EMPTY_DATE = "__.__.____";

function applyDateMask(input: HTMLInputElement, previous: string, mask: string, edit?: InputEvent): string {
  const slots = previous.split("");
  const cursor = input.selectionStart ?? input.value.length;
  let caret = 0;
  if (edit?.data != null || edit?.inputType.startsWith("delete")) {
    const inserted = edit.data ?? "";
    const digits = inserted.replace(/\D/g, "");
    const start = cursor - inserted.length;
    const end = previous.length - (input.value.length - cursor);
    caret = start;
    // У разделителя удаляется соседняя цифра, остальные позиции сохраняются.
    if (end === start + 1 && mask[start] !== "_" && !inserted) {
      const backwards = edit.inputType === "deleteContentBackward";
      caret = backwards ? start - 1 : end;
      slots[caret] = "_";
    } else if (!inserted || digits) {
      for (let position = start; position < end; position++) {
        if (mask[position] === "_") slots[position] = "_";
      }
      for (const digit of digits) {
        if (mask[caret] !== "_") caret++;
        if (caret >= slots.length) break;
        slots[caret++] = digit;
      }
    }
  } else {
    const digits = input.value.replace(/\D/g, "");
    let index = 0;
    for (let position = 0; position < mask.length; position++) {
      if (mask[position] === "_") slots[position] = digits[index++] ?? "_";
    }
    const firstEmpty = slots.indexOf("_");
    caret = firstEmpty === -1 ? mask.length : firstEmpty;
  }
  if (mask[caret] && mask[caret] !== "_") caret++;
  const value = slots.join("");
  input.value = value;
  input.setSelectionRange(caret, caret);
  return value;
}

export type CalendarInputProps = Omit<InputProps, "type" | "onChange" | "value" | "defaultValue"> & {
  value?: string;
  onChange?: (value: string) => void;
  showTime?: boolean;
  calendarLabel?: string;
  preserveValueWhileTyping?: boolean;
};

function parseDate(text: string, showTime: boolean): string | undefined {
  const displayDate = /^(\d{2})\.(\d{2})\.(\d{4})(?:[ ,]+(\d{2}:\d{2}))?$/.exec(text);
  const iso = displayDate
    ? `${displayDate[3]}-${displayDate[2]}-${displayDate[1]}${displayDate[4] ? "T" + displayDate[4] : ""}`
    : text.replace(" ", "T");
  const pattern = showTime ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (!pattern.test(iso)) return;
  const date = dayjs(iso);
  if (date.isValid() && date.format(showTime ? DATETIME_FORMAT : DATE_FORMAT) === iso) return iso;
}

function CalendarTimeControl({ date, initialTime, onSelect }: {
  date?: Date;
  initialTime: string;
  onSelect: (value: string) => void;
}) {
  const [time, setTime] = useState(initialTime);
  const value = date ? parseDate(`${dayjs(date).format(DATE_FORMAT)}T${time}`, true) : undefined;
  return <div className="flex flex-wrap items-center gap-2">
    <label className="flex items-center gap-2">Время
      <Input className="w-24" inputMode="numeric" autoComplete="off"
        value={time}
        onFocus={event => event.currentTarget.setSelectionRange(0, 0)}
        onClick={event => {
          const input = event.currentTarget;
          if (input.selectionStart === input.selectionEnd) input.setSelectionRange(0, 0);
        }}
        onChange={event => setTime(applyDateMask(event.currentTarget, time, EMPTY_TIME,
          event.nativeEvent instanceof InputEvent ? event.nativeEvent : undefined))} />
    </label>
    <Button type="button" size="sm" disabled={!value}
      onClick={() => { if (value) onSelect(value); }}>Выбрать</Button>
  </div>;
}

export function CalendarInput({
  value = "", onChange, showTime = false, calendarLabel, preserveValueWhileTyping = false,
  disabled, readOnly, onBlur, onFocus, onClick, placeholder, ...props
}: CalendarInputProps) {
  const { componentDisabled } = useUiSettings();
  const inactive = disabled || componentDisabled;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ text: string; value: string; invalid: boolean }>();
  const [calendarDate, setCalendarDate] = useState<Date>();
  const selected = value ? dayjs(value) : undefined;
  const currentDraft = draft?.value === value ? draft : undefined;
  const label = calendarLabel ?? props["aria-label"];
  const dateMask = showTime ? `${EMPTY_DATE} ${EMPTY_TIME}` : EMPTY_DATE;
  const displayFormat = showTime ? "DD.MM.YYYY HH:mm" : "DD.MM.YYYY";
  const displayValue = currentDraft?.text ?? selected?.format(displayFormat) ?? "";

  function commit(next: string) {
    onChange?.(next);
    setDraft(undefined);
    setOpen(false);
  }

  function toggle(nextOpen: boolean) {
    if (nextOpen) setCalendarDate(selected?.toDate());
    setOpen(nextOpen);
  }

  return <Popover open={open && !inactive && !readOnly} onOpenChange={toggle}>
    <PopoverAnchor asChild>
      <div className="calendar-field">
        <Input {...props} type="text" disabled={inactive} readOnly={readOnly}
          aria-invalid={props["aria-invalid"] || currentDraft?.invalid || undefined}
          placeholder={placeholder ?? dateMask}
          autoComplete="off" inputMode="numeric"
          value={displayValue}
          onFocus={event => {
            if (!displayValue && !readOnly) {
              const input = event.currentTarget;
              input.value = dateMask;
              input.setSelectionRange(0, 0);
              setDraft({ text: dateMask, value, invalid: false });
            }
            onFocus?.(event);
          }}
          onClick={event => {
            if (event.currentTarget.value === dateMask) event.currentTarget.setSelectionRange(0, 0);
            onClick?.(event);
          }}
          onBlur={event => {
            if (!currentDraft?.invalid || preserveValueWhileTyping) setDraft(undefined);
            onBlur?.(event);
          }}
          onChange={event => {
            const input = event.currentTarget;
            const edit = event.nativeEvent instanceof InputEvent ? event.nativeEvent : undefined;
            const raw = edit?.inputType === "insertFromPaste" ? edit.data ?? input.value : input.value;
            const formatted = showTime ? raw.replace(COMPACT_DATETIME, "$1:$2") : raw;
            const pasted = !edit || edit.inputType === "insertFromPaste" ? parseDate(formatted, showTime) : undefined;
            const text = pasted ? dayjs(pasted).format(displayFormat) : applyDateMask(input, displayValue || dateMask, dateMask, edit);
            const next = text === dateMask ? "" : parseDate(text, showTime);
            const formValue = next ?? (preserveValueWhileTyping ? value : "");
            setDraft({ text, value: formValue, invalid: next === undefined });
            if (next !== undefined || formValue !== value) onChange?.(formValue);
          }} />
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="calendar-field__trigger"
            disabled={inactive || readOnly} aria-label={label ? `Открыть календарь: ${label}` : "Открыть календарь"}>
            <CalendarDays aria-hidden />
          </Button>
        </PopoverTrigger>
      </div>
    </PopoverAnchor>
    <PopoverContent align="start" className="calendar-field__popup w-auto gap-0 p-0" aria-label={label ? `Календарь: ${label}` : "Календарь"}>
      <Calendar mode="single" required autoFocus defaultMonth={calendarDate} selected={calendarDate}
        labels={{ labelPrevious: () => "Предыдущий месяц", labelNext: () => "Следующий месяц" }}
        onSelect={date => {
          if (showTime) setCalendarDate(date);
          else commit(dayjs(date).format(DATE_FORMAT));
        }} />
      {(showTime || value) && <div className="flex flex-col items-start gap-2 border-t border-border p-3">
        {showTime && <CalendarTimeControl date={calendarDate}
          initialTime={selected?.isValid() ? selected.format("HH:mm") : EMPTY_TIME} onSelect={commit} />}
        {value && <Button type="button" size="sm" variant="ghost" onClick={() => commit("")}>Очистить дату</Button>}
      </div>}
    </PopoverContent>
  </Popover>;
}
