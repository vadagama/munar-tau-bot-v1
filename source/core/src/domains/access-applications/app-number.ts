import type { DbExecutor } from "../../db/client.ts";

export async function allocateApplicationNumber(exec: DbExecutor, registeredAt: Date, isTest: boolean): Promise<string> {
  const year = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Almaty", year: "numeric",
  }).format(registeredAt));
  const [counter] = await exec.query<{ seq: string }>(
    `insert into number_sequence(key,year,seq) values ($1,$2,1)
     on conflict(key,year) do update set seq=number_sequence.seq+1 returning seq`,
    [isTest ? "access_application_test" : "access_application", year],
  );
  return `${isTest ? "ТЗА" : "ЗА"}-${String(year).slice(-2)}-${String(counter!.seq).padStart(5, "0")}`;
}
