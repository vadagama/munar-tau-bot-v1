import { useEffect, useState } from "react";
import { FILE_TYPES, validateFile } from "../../../core/src/domains/requests/file-format";
import { Form, Input } from "../forms-ui";
import { Button } from "../components/cabinet-button";

export function DocumentFileField({ file, disabled, onChange }: {
  file: File | null;
  disabled: boolean;
  onChange: (file: File | null) => void;
}) {
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) { setUrl(""); return; }
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return <Form.Item label="Файл документа">
    <div className="grid gap-2">
      <Input type="file" accept={Object.keys(FILE_TYPES).map(ext => `.${ext}`).join(",")} aria-label="Файл документа" disabled={disabled}
        onChange={event => {
          const next = event.target.files?.[0];
          event.target.value = "";
          if (!next) return;
          try {
            const extension = next.name.split(".").pop()?.toLowerCase() ?? "";
            validateFile(next.name, next.size, next.type || FILE_TYPES[extension]?.[0]);
            setError("");
            onChange(next);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Не удалось выбрать файл");
          }
        }} />
      {error && <span role="alert" className="text-destructive">{error}</span>}
      {file && <div className="grid gap-2 rounded-md border p-3">
        {url && file.type === "application/pdf" && <iframe title={file.name} src={url} className="h-64 w-full" />}
        {url && file.type.startsWith("image/") && <img src={url} alt={file.name} className="max-h-64 max-w-full object-contain" />}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="break-all">{file.name} · {Math.ceil(file.size / 1024)} КБ</span>
          <Button danger disabled={disabled} onClick={() => onChange(null)}>Убрать файл</Button>
        </div>
      </div>}
    </div>
  </Form.Item>;
}
