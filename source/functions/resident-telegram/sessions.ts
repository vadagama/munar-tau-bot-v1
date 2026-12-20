import { miniSessions } from "../_shared/mini-sessions.ts";

export const { startMiniSession, readMiniSession, revokeMiniSession } = miniSessions("resident_telegram_session");
