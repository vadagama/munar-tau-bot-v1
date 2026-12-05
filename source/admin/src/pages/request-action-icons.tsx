import { CircleCheck, Check, CircleX, MessageSquare, FileSearch, CirclePause, CirclePlay, CircleHelp, Redo2, CornerUpLeft, ShieldCheck, Send, Undo2 } from "lucide-react";
import type { ReactNode } from "react";

/** Иконки дополняют подписи: доступное имя действия остаётся текстовым. */
export const REQUEST_ACTION_ICONS: Record<string, ReactNode> = {
  start_review: <FileSearch aria-hidden />,
  ask_clarification: <CircleHelp aria-hidden />,
  answer_clarification: <MessageSquare aria-hidden />,
  resolve_clarification: <Check aria-hidden />,
  start_work: <CirclePlay aria-hidden />,
  hold: <CirclePause aria-hidden />,
  resume: <CirclePlay aria-hidden />,
  submit_result: <Send aria-hidden />,
  confirm_result: <CircleCheck aria-hidden />,
  return_result: <CornerUpLeft aria-hidden />,
  admin_close: <ShieldCheck aria-hidden />,
  withdraw_report: <Undo2 aria-hidden />,
  reopen: <Redo2 aria-hidden />,
  plan_rework: <Redo2 aria-hidden />,
  cancel_request: <CircleX aria-hidden />,
  approve_cancel: <Check aria-hidden />,
  reject_cancel: <CircleX aria-hidden />,
  reject: <CircleX aria-hidden />,
  appeal_reject: <CircleHelp aria-hidden />,
  uphold_appeal: <CircleCheck aria-hidden />,
  submit: <Send aria-hidden />,
};
