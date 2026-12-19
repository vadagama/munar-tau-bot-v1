import { ApiError } from "../../core/src/errors/api.ts";

export async function readBody(request: Request, maximumBytes: number) {
  if (Number(request.headers.get("content-length")) > maximumBytes) {
    throw new ApiError("VALIDATION_FAILED");
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "";
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maximumBytes) throw new ApiError("VALIDATION_FAILED");
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    const parsed: unknown = raw.trim() ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ApiError("VALIDATION_FAILED");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new ApiError("VALIDATION_FAILED");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
