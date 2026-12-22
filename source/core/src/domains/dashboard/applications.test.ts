import { expect, it, vi } from "vitest";
import { applicationAnalytics } from "../access-applications/gate-queries.ts";
import { makeTestActor, B1 } from "../../testing/actors.ts";

it("считает поданные заявки по интервалам и текущим состояниям в области сотрудника", async () => {
  const query = vi.fn().mockResolvedValue([
    { label: "0–6", state: "new", count: 2 }, { label: "0–6", state: "closed", count: 1 },
    { label: "6–12", state: "closed", count: 3 },
  ]);
  const actor = makeTestActor("administrator", [B1]);
  const result = await applicationAnalytics({ query }, actor, "day");
  expect(result.buckets.map(b => b.submitted)).toEqual([3, 3, 0, 0]);
  expect(result.states).toEqual({ new: 2, closed: 4 });
  expect(query.mock.calls[0]![1].slice(0, 3)).toEqual([actor.person.isTest, false, [B1]]);
  expect(query.mock.calls[0]![0]).toContain("a.state<>'draft'");
});
