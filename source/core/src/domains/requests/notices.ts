import { fmtDate } from "../../bot/text.ts";
import { requestStateLoc } from "../../locales/requests.ts";
import { templateNotice } from "../../templates/notice.ts";
import type { RequestRow } from "./access.ts";

function requestVars(row: RequestRow) {
  return { number: row.number, description: row.description };
}

export function requestRegisteredNotice(row: RequestRow) {
  return templateNotice("notices.request.registered", {
    ...requestVars(row),
    deadline: fmtDate(row.first_response_due_at),
  });
}

export function requestStatusNotice(
  row: RequestRow,
  message?: { text: string },
) {
  const status = requestStateLoc(row.state);
  const vars = {
    ...requestVars(row),
    status_ru: status.ru,
    status_kk: status.kk,
  };
  return message
    ? templateNotice("notices.request.status_message", {
      ...vars,
      message_text: message.text,
    })
    : templateNotice("notices.request.status", vars);
}

export function requestMessageNotice(row: RequestRow, text: string) {
  return text
    ? templateNotice("notices.request.message", {
      ...requestVars(row),
      message_text: text,
    })
    : templateNotice("notices.request.attachment", requestVars(row));
}
