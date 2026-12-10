import { expect, it, vi } from "vitest";
import type { DbClient } from "../db/client.ts";
import { createGateDraft } from "../domains/access-applications/gate-drafts.ts";
import { submitGateDraft } from "../domains/access-applications/gate-submission.ts";
import { MemoryAuditRepo } from "../testing/memory.ts";
import type { Actor } from "../pdp/types.ts";
import { applicationStep } from "./access-applications.ts";
import { replyText, type BotReply } from "./keyboard.ts";
import { navigationReply } from "./navigation.ts";

vi.mock("../domains/access-applications/gate-drafts.ts", () => ({ createGateDraft: vi.fn() }));
vi.mock("../domains/access-applications/gate-submission.ts", () => ({ submitGateDraft: vi.fn() }));
const premises = "11111111-1111-4111-8111-111111111111";
const barrier = "22222222-2222-4222-8222-222222222222";
const id = "33333333-3333-4333-8333-333333333333";

function button(reply: BotReply, predicate: (value: string) => boolean) {
  const data = typeof reply === "string" ? undefined : reply.buttons?.flat().find(item => predicate(item.data))?.data;
  expect(data).toBeDefined();
  return data!;
}

it("пункт заявок идёт раньше обращений", () => {
  const reply = navigationReply("Меню", "registration", "ru", undefined, "/start", true);
  const rows = typeof reply === "string" ? [] : reply.buttons?.flat().map(b => b.data) ?? [];
  expect(rows.indexOf("/applications")).toBeGreaterThanOrEqual(0);
  expect(rows.indexOf("/applications")).toBeLessThan(rows.indexOf("/requests"));
});

it.each(["ru", "kk"] as const)("бот %s подаёт заявку из возобновлённого черновика", async language => {
  const actor: Actor = {
    person: { id: "person", status: "active", isTest: true, fullName: "" },
    profile: { id: "profile", personId: "person", language, isTest: true }, assignments: [], emulation: null,
  };
  let state: unknown = {};
  let submitted = false;
  const query = vi.fn(async (sql: string, args?: unknown[]) => {
    if (sql.includes("select state from bot_dialog")) return [{ state }];
    if (sql.includes("update bot_dialog_channel")) { state = JSON.parse(String(args?.[1])); return []; }
    if (sql.includes("from premises p")) return [{ id: premises, label: "Дом, 10" }];
    if (sql.includes("from access_barrier b")) return [{ id: barrier, name: "Въезд" }];
    if (sql.includes("from access_application a")) return [{
      id, kind: "gate_opening", author_person_id: "person", barrier_name: "Въезд", plate_number: "123ABC02",
      number: submitted ? "ТЗА-26-00001" : null, version: submitted ? 2 : 1, state: submitted ? "new" : "draft",
    }];
    return [];
  });
  const deps = { db: { query: query as DbClient["query"] } as DbClient, audit: new MemoryAuditRepo() };
  vi.mocked(createGateDraft).mockResolvedValue({ id } as Awaited<ReturnType<typeof createGateDraft>>);
  vi.mocked(submitGateDraft).mockImplementation(async () => {
    submitted = true;
    return { id } as Awaited<ReturnType<typeof submitGateDraft>>;
  });
  const step = (text: string) => applicationStep(deps, "123", text, actor);
  let reply = await step("/ga start");
  reply = await step(button(reply, data => data.endsWith(premises)));
  reply = await step(button(reply, data => data.endsWith(barrier)));
  reply = await step("123ABC02");
  reply = await step(button(reply, data => data.endsWith(" now")));
  await step(button(reply, data => data.endsWith(" skip")));
  expect(vi.mocked(createGateDraft)).toHaveBeenCalledWith(deps, actor,
    expect.objectContaining({ premises_id: premises, barrier_id: barrier, arrival_mode: "on_arrival", track_url: null }), expect.any(String), undefined);
  reply = await step(`/gateapplication ${id}`);
  reply = await step(button(reply, data => data.startsWith("/gasend ")));
  expect(replyText(reply)).toContain("ТЗА-26-00001");
});
