type WorkerTargets = {
  request?: unknown;
  task?: unknown;
  application?: unknown;
};

export function workerMiniAppMarkup(
  origin: string | undefined,
  original: unknown,
  targets: WorkerTargets,
  language: string,
): unknown {
  if (origin !== "https://osi-worker.pages.dev") return original;
  const target = (["application", "task", "request"] as const).find((kind) =>
    typeof targets[kind] === "string"
  );
  const id = target && targets[target];
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
  ) return original;
  const url = new URL(origin);
  url.searchParams.set("target", target + "_" + id);
  const parsed = original && typeof original === "object"
    ? original as { inline_keyboard?: unknown[][] }
    : {};
  return {
    inline_keyboard: [...(parsed.inline_keyboard ?? []), [{
      text: language === "kk" ? "Қолданбада ашу" : "Открыть в приложении",
      web_app: { url: url.toString() },
    }]],
  };
}
