import { assertEquals, assertRejects } from "@std/assert";
import { ApiError } from "../../core/src/errors/api.ts";
import { runStages } from "./stages.ts";

for (const [lane, background, preparation, delivery] of [
  ["general", 30000, 35000, 45000],
  ["access-applications", 5000, 7000, 10000],
] as const) {
  Deno.test(`jobs: ${lane} проверяет срок между этапами и резервирует время доставки`, async () => {
    const start = 123;
    let now = start;
    const calls: number[] = [];
    function consume(deadline: number) {
      calls.push(deadline);
      now = deadline;
      return 1;
    }
    const result = await runStages({
      lane,
      background: { first: consume, late: consume },
      preparation: { outbox: consume, late: consume },
      deliver: consume,
    }, () => now);
    assertEquals(calls, [start + background, start + preparation, start + delivery]);
    assertEquals(result, { status: "ok", processed: 2, sent: 1 });
  });
}

Deno.test("jobs: учитывает завершённые операции при нескольких сбоях до доставки", async () => {
  const error = await assertRejects(() => runStages({
    lane: "general",
    background: {
      reports: () => Promise.resolve(3),
      reportExports: () => Promise.reject(new Error("private")),
      scheduledJobs: () => 2,
    },
    preparation: {
      outbox: () => { throw new Error("private"); },
      digests: () => 1,
    },
    deliver: () => 4,
  }), ApiError);
  assertEquals(error.details, {
    failed_stages: ["reportExports", "outbox"],
    processed: 6,
    sent: 4,
  });
});
