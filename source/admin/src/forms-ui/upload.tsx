import { useRef, type ReactNode } from "react";
import { useUiSettings } from "../components/ui-settings";

export function Upload({ accept, beforeUpload, disabled, children }: {
  accept?: string; disabled?: boolean; showUploadList?: boolean; children: ReactNode;
  beforeUpload: (file: File) => unknown;
}) {
  const { componentDisabled } = useUiSettings();
  const ref = useRef<HTMLInputElement>(null);
  const inactive = disabled || componentDisabled;
  return <span>
    <input type="file" ref={ref} hidden accept={accept} disabled={inactive} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file && !inactive) void beforeUpload(file);
    }} />
    <span onClick={() => { if (!inactive) ref.current?.click(); }}>{children}</span>
  </span>;
}
