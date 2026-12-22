import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";

export function WorkerSelect(props: ComponentProps<"select">) {
  return <span className="resident-select">
    <select {...props} />
    <ChevronDown size={16} aria-hidden="true" />
  </span>;
}
