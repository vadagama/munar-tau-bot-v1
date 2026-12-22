import type { Actor } from "../pdp/types.ts";
import type { DbExecutor } from "../db/client.ts";
import type { RegistryDeps } from "../domains/registry/service.ts";
import type { Row } from "../domains/registry/validation.ts";
import type { BotReply } from "./keyboard.ts";
import type { Lang } from "./text.ts";

/** Обработчики разделяют состояние и транзакцию одного шага анкеты. */
export interface RegistrationDialog {
  deps: RegistryDeps;
  exec: DbExecutor;
  actor: Actor | null;
  telegramId: string;
  state: Row;
  L: Lang;
  save: (reply: BotReply) => Promise<BotReply>;
  parts: string[];
  cmd: string | undefined;
}
