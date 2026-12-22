import { assertEquals, assertRejects } from "@std/assert";
import { telegramSendPublicationFile } from "./publication-media.ts";

Deno.test("Publication photos stay in the app and documents are uploaded to Telegram", async () => {
  const previous = globalThis.fetch;
  const calls: { path: string; photo?: string; document?: string }[] = [];
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/photo") throw new Error("Unexpected photo download");
    if (url.hostname === "storage.example") return Promise.resolve(new Response("file bytes"));
    const body = init?.body as FormData;
    calls.push({ path: url.pathname, photo: (body.get("photo") as File)?.name, document: (body.get("document") as File)?.name });
    return Promise.resolve(Response.json({ ok: true }));
  };
  try {
    await telegramSendPublicationFile("stub", "123", { url: "https://storage.example/photo", filename: "image.png", mime: "image/png" });
    await telegramSendPublicationFile("stub", "123", { url: "https://storage.example/doc", filename: "report.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    assertEquals(calls, [
      { path: "/botstub/sendDocument", photo: undefined, document: "report.docx" },
    ]);
  } finally { globalThis.fetch = previous; }
});

Deno.test("Telegram throttling preserves retry_after instead of trying another media type", async () => {
  const previous = globalThis.fetch;
  const methods: string[] = [];
  globalThis.fetch = (input) => {
    const url = new URL(String(input));
    if (url.hostname === "storage.example") return Promise.resolve(new Response("file bytes"));
    methods.push(url.pathname);
    return Promise.resolve(Response.json({ ok: false, parameters: { retry_after: 10 } }, { status: 429 }));
  };
  try {
    const error = await assertRejects(() => telegramSendPublicationFile("stub", "123", { url: "https://storage.example/video", filename: "clip.mp4", mime: "video/mp4" }), Error, "TELEGRAM_429");
    assertEquals((error as { retryAfter?: number }).retryAfter, 10);
    assertEquals(methods, ["/botstub/sendVideo"]);
  } finally { globalThis.fetch = previous; }
});
