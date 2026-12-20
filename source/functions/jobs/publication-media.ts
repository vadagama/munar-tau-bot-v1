import type { PublicationDeliveryFile } from "../../core/src/domains/notifications/publication-files.ts";

async function sendMedia(token: string, chatId: string, file: PublicationDeliveryFile, blob: Blob, field: "photo" | "document" | "video") {
  const method = { photo: "sendPhoto", document: "sendDocument", video: "sendVideo" }[field];
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set(field, blob, file.filename);
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", body: form, signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({})) as { ok?: boolean; parameters?: { retry_after?: number } };
  if (response.ok && result.ok === true) return;
  throw Object.assign(new Error(`TELEGRAM_${response.status}`), {
    status: response.status, retryAfter: result.parameters?.retry_after, blocked: response.status === 403,
  });
}

export async function telegramSendPublicationFile(token: string, chatId: string, file: PublicationDeliveryFile) {
  const response = await fetch(file.url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`PUBLICATION_STORAGE_${response.status}`);
  const blob = await response.blob();
  const field = file.mime.startsWith("image/") && blob.size <= 10_000_000 ? "photo"
    : file.mime === "video/mp4" ? "video" : "document";
  try {
    await sendMedia(token, chatId, file, blob, field);
  } catch (error) {
    // Telegram rejects some image formats and aspect ratios even within the byte limit.
    if (field === "document" || (error as { status?: number }).status !== 400) throw error;
    await sendMedia(token, chatId, file, blob, "document");
  }
}
