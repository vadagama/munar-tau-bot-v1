import { cabinetTokens as token } from "../lib/cabinet-theme";
import { Input, type InputProps } from "../forms-ui";

/** Подпись остаётся над датой при переносе строки фильтров. */
export function FilterDate({ label, style, ...props }: InputProps & { label: string }) {
  return <label className="list-filter-date">{label}
    <Input type="date" {...props} style={{ height: token.controlHeight, ...style }} />
  </label>;
}
