import type { DbExecutor } from "../db/client.ts";

/** Пункт нативного меню команд Telegram (BotCommand из setMyCommands). */
export interface BotCommandItem {
  command: string;
  description: string;
}

/** Нативный список команд жителя одинаков до и после регистрации. */
export const RESIDENT_MENU_UNREGISTERED: Record<"ru" | "kk", BotCommandItem[]> = {
  ru: [{ command: "start", description: "Открыть кабинет жителя" }],
  kk: [{ command: "start", description: "Тұрғын кабинетін ашу" }],
};
export const RESIDENT_MENU_REGISTERED = RESIDENT_MENU_UNREGISTERED;

/**
 * Применение меню в Telegram: выставляет chat-области (default + языковые)
 * воркера доставки. Сбой не должен влиять на саму доставку уведомления.
 */
export type ChatMenuSync = (
  telegramId: string,
  registered: boolean,
) => Promise<void>;

/**
 * Приводит chat-меню команд жителя к текущему состоянию регистрации
 * (REG-01/02, тот же предикат, что у inline-кнопки «Регистрация» в
 * actorForTelegram). Один apply на изменение: флаг хранится в
 * bot_dialog_channel.menu_registered (не в state — его пишут транзакции
 * вебхука под FOR UPDATE). Состояние регистрации вычисляется независимо от
 * наличия строки диалога: житель, ещё не писавший боту (анкета через кабинет),
 * тоже должен получить chat-меню без «Регистрации». Сбой apply оставляет флаг
 * прежним, поэтому синк повторится при следующей доставке; после удаления
 * анкеты меню вернётся к полному списку при ближайшей доставке. Строка
 * диалога при отсутствии создаётся заглушкой — loadDialog наполнит её при
 * первом сообщении.
 */
export async function syncResidentChatMenu(
  exec: DbExecutor,
  telegramId: string,
  apply: ChatMenuSync,
): Promise<void> {
  const [row] = await exec.query<{
    menu_registered: boolean | null;
    registered: boolean;
  }>(
    `select
       (select d.menu_registered from bot_dialog_channel d
        where d.telegram_user_id=$1 and d.bot='resident') as menu_registered,
     exists(
       select 1 from profile pr join person n on n.id=pr.person_id
       where pr.telegram_user_id=$1
         and pr.archived_at is null and n.status='active'
     ) as registered`,
    [telegramId],
  );
  const registered = Boolean(row?.registered);
  if (row?.menu_registered === registered) return;
  await apply(telegramId, registered);
  await exec.query(
    `insert into bot_dialog_channel(telegram_user_id,bot,menu_registered)
     values ($1,'resident',$2)
     on conflict (bot,telegram_user_id) do update
     set menu_registered=excluded.menu_registered,updated_at=now()`,
    [telegramId, registered],
  );
}
