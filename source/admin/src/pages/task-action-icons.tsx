import { ArrowRight, CircleCheck, CircleX, Link2, Plus, RefreshCw, Trash2, Upload, UserPlus } from "lucide-react";
import type { ReactNode } from "react";
import { REQUEST_ACTION_ICONS } from "./request-action-icons";

export const TASK_ACTION_ICONS: Record<string, ReactNode> = {
  accept: <CircleCheck aria-hidden />,
  approve: REQUEST_ACTION_ICONS.confirm_result,
  ask_clarification: REQUEST_ACTION_ICONS.ask_clarification,
  assign: <UserPlus aria-hidden />,
  cancel: REQUEST_ACTION_ICONS.cancel_request,
  create: <Plus aria-hidden />,
  decline: <CircleX aria-hidden />,
  open_report: <ArrowRight aria-hidden />,
  refresh: <RefreshCw aria-hidden />,
  remove: <Trash2 aria-hidden />,
  replace_canceled: <Link2 aria-hidden />,
  report: REQUEST_ACTION_ICONS.submit_result,
  resume: REQUEST_ACTION_ICONS.resume,
  return: REQUEST_ACTION_ICONS.return_result,
  start: REQUEST_ACTION_ICONS.start_work,
  suspend: REQUEST_ACTION_ICONS.hold,
  upload: <Upload aria-hidden />,
};
