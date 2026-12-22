import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@munar/client/api";
import type { ReportKind } from "./report-types";

interface ExportJob {
  id: string;
  state: "pending" | "running" | "ready" | "failed";
  error?: string | null;
}

const exportErrors: Record<string, string> = {
  ACCESS_REVOKED: "Исходные полномочия отозваны",
  REPORT_TOO_LARGE: "Отчёт слишком большой. Сузьте фильтры.",
};

function waitForNextPoll(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, 3000);
    function cancel() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function useReportExport(
  kind: ReportKind,
  filters: { from: string; to: string; building_ids?: string; assignee_id?: string; state?: string },
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const intent = useRef<{ fingerprint: string; key: string } | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function download() {
    if (running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    const body = { ...filters, kind, building_ids: filters.building_ids?.split(",") };
    const fingerprint = JSON.stringify(body);
    if (intent.current?.fingerprint !== fingerprint) {
      intent.current = { fingerprint, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError(null);
    try {
      let job = await apiFetch<ExportJob>("/v1/reports/export", {
        method: "POST", body, idempotencyKey: intent.current.key, signal,
      });
      const expires = Date.now() + 5 * 60_000;
      while (job.state === "pending" || job.state === "running") {
        if (Date.now() >= expires) throw new Error("Файл ещё формируется. Нажмите кнопку Excel, чтобы продолжить ожидание.");
        await waitForNextPoll(signal);
        job = await apiFetch<ExportJob>(`/v1/reports/exports/${job.id}`, { signal });
      }
      signal.throwIfAborted();
      if (job.state === "failed") {
        intent.current = null;
        throw new Error(exportErrors[job.error ?? ""] ?? "Не удалось сформировать файл");
      }
      const file = await apiFetch<{ url: string; filename: string }>(`/v1/reports/exports/${job.id}/url`, { signal });
      signal.throwIfAborted();
      const link = document.createElement("a");
      link.href = file.url;
      link.download = file.filename;
      link.rel = "noreferrer";
      document.body.append(link);
      link.click();
      link.remove();
      intent.current = null;
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : "Экспорт недоступен");
    } finally {
      running.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  return { busy, error, download };
}
