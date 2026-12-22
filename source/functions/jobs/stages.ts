import { ApiError } from "../../core/src/errors/api.ts";

type Stage = (deadline: number) => number | Promise<number>;

const budgets = {
  general: { total: 45000, preparation: 5000, delivery: 10000 },
  "access-applications": { total: 10000, preparation: 2000, delivery: 3000 },
};

interface Launch {
  lane: keyof typeof budgets;
  background: Record<string, Stage>;
  preparation: Record<string, Stage>;
  deliver: Stage;
}

/** Этапы используют свои транзакции. Внешняя транзакция только удерживает
 * блокировку запуска. Ошибка одного этапа не отменяет готовую доставку. */
export async function runStages(launch: Launch, now: () => number = Date.now) {
  const budget = budgets[launch.lane];
  const deadline = now() + budget.total;
  const preparationDeadline = deadline - budget.delivery;
  const backgroundDeadline = preparationDeadline - budget.preparation;
  const failed: string[] = [];

  async function run(name: string, stage: Stage, until: number) {
    const started = now();
    try {
      return await stage(until);
    } catch {
      failed.push(name);
      // Исключения могут содержать SQL, адреса и данные получателя.
      console.error("jobs.stage_failed", { stage: name, elapsed_ms: now() - started });
      return null;
    }
  }

  let processed = 0;
  for (const [stages, until] of [
    [launch.background, backgroundDeadline],
    [launch.preparation, preparationDeadline],
  ] as const) {
    for (const [name, stage] of Object.entries(stages)) {
      if (now() >= until) break;
      processed += (await run(name, stage, until)) ?? 0;
    }
  }
  const sent = await run("delivery", launch.deliver, deadline);
  if (failed.length) {
    throw new ApiError("INTERNAL", undefined, { failed_stages: failed, processed, sent });
  }
  return { status: "ok", processed, sent };
}
