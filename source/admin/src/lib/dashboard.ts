import { useEffect, useRef, useState } from "react";
import type { DashboardWidget } from "../../../core/src/domains/dashboard/service";
import type { DashboardPeriod, PeriodBucket } from "../../../core/src/domains/dashboard/period";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { useCabinetIdentity } from "./identity";
import { usePageRefresh } from "@munar/client/use-page-refresh";
export type { DashboardWidget, DashboardPeriod };
export interface DashboardResponse {
  widgets: DashboardWidget[]; analytics: boolean; registration_analytics?: boolean;
  assistant: { state: "disabled" | "limit" | "unavailable" };
  generated_at: string;
}
export interface DashboardAnalytics {
  period: DashboardPeriod; from: string; to: string;
  buckets: Array<PeriodBucket & { created: number; closed: number }>;
  kinds: Array<{ kind: string; count: number }>;
}
export interface DashboardTasksAnalytics {
  period: DashboardPeriod; from: string; to: string;
  buckets: Array<PeriodBucket & { created: number; accepted: number }>;
  states: Array<{ state: string; count: number }>;
}
export interface DashboardQualityAnalytics {
  period: DashboardPeriod; from: string; to: string;
  buckets: Array<PeriodBucket & {
    requests_late: number; accepted_late: number;
    median_hours: number | null; avg_rating: number | null; rated: number;
  }>;
}
export interface DashboardTasksWorkload {
  workload: Array<{ person_id: string | null; name: string; open: number; overdue: number }>;
}
export interface DashboardIncidentsAnalytics {
  period: DashboardPeriod; from: string; to: string;
  buckets: Array<PeriodBucket & { created: number; completed: number }>;
}
export interface DashboardRegistrationsAnalytics {
  period: DashboardPeriod; from: string; to: string;
  buckets: Array<PeriodBucket & { primary: number; binding: number }>;
}
export function useDashboardIdentity() {
  const { identity, roles } = useCabinetIdentity();
  const me = identity?.me;
  return { identity, key: me ? `${me.profile.id}:${me.person.id}:${me.person.is_test}:${me.emulation?.session_id ?? "real"}:${roles.slice().sort().join(",")}` : "" };
}

// Короткие переходы между страницами и вкладками не перечитывают все графики.
const dashboardReads = new Map<string, { request: Promise<unknown>; expiresAt: number }>();
const DASHBOARD_FRESH_MS = 30_000;

function fetchDashboardResource<T>(key: string, path: string, force: boolean): Promise<T> {
  const now = Date.now();
  for (const [entryKey, entry] of dashboardReads) {
    if (entry.expiresAt <= now) dashboardReads.delete(entryKey);
  }
  const existing = dashboardReads.get(key);
  if (existing && (!force || existing.expiresAt === Infinity)) return existing.request as Promise<T>;
  const entry = {
    request: apiFetch<T>(path).then(data => {
      entry.expiresAt = Date.now() + DASHBOARD_FRESH_MS;
      return data;
    }, error => {
      if (error instanceof ApiClientError && error.status === 429) entry.expiresAt = Date.now() + DASHBOARD_FRESH_MS;
      else dashboardReads.delete(key);
      throw error;
    }),
    expiresAt: Infinity,
  };
  dashboardReads.set(key, entry);
  return entry.request;
}

/** Keys are checked during render as well as resolution: never paint another actor's snapshot. */
export function useDashboardResource<T>(path: string | null) {
  const { identity, key } = useDashboardIdentity();
  const me = identity?.me;
  const resourceKey = JSON.stringify([key, me?.session?.id, me?.assignments, path]);
  const generation = useRef(0);
  const [snapshot, setSnapshot] = useState<{ key: string; data?: T; error?: string }>({ key: "" });
  const load = async (force = false) => {
    const current = ++generation.current;
    if (!key || !path) return;
    try {
      const data = await fetchDashboardResource<T>(resourceKey, path, force);
      if (current === generation.current) setSnapshot({ key: resourceKey, data });
    } catch (e) {
      if (current !== generation.current) return;
      const rateLimited = e instanceof ApiClientError && e.status === 429;
      setSnapshot(previous => ({
        key: resourceKey,
        data: rateLimited && previous.key === resourceKey ? previous.data : undefined,
        error: e instanceof Error ? e.message : "Не удалось загрузить данные",
      }));
    }
  };
  useEffect(() => { void load(); return () => { generation.current++; }; }, [resourceKey]);
  const reload = () => load(true);
  usePageRefresh(() => load(), !!key && !!path, reload);
  const current = snapshot.key === resourceKey ? snapshot : undefined;
  return { data: current?.data, error: current?.error, loading: !!path && !!key && !current, reload };
}
export const dashboardPeriodOptions: { value: DashboardPeriod; label: string }[] = [
  { value: "day", label: "День" },
  { value: "week", label: "Неделя" },
  { value: "month", label: "Месяц" },
  { value: "year", label: "Год" },
];
export interface DashboardPreferences { order: string[]; hidden: string[]; limits: Record<string, number>; period: DashboardPeriod }
export const dashboardDefaults = (): DashboardPreferences => ({ order: ["new", "action", "registrations", "bindings", "tasks", "incidents", "flow", "kinds", "application-flow", "application-states", "task-flow", "task-states", "lead", "overdue", "rating", "task-load", "incident-flow", "registrations-flow"], hidden: [], limits: {}, period: "month" });
export function parseDashboardPreferences(raw: string | null): DashboardPreferences {
  const base = dashboardDefaults();
  try {
    const v = JSON.parse(raw ?? "null");
    if (!v || !Array.isArray(v.order) || !Array.isArray(v.hidden)) return base;
    const valid = (x: unknown): x is string => typeof x === "string" && base.order.includes(x);
    return { order: [...new Set([...v.order.filter(valid), ...base.order])], hidden: v.hidden.filter(valid),
      period: dashboardPeriodOptions.find(option => option.value === v.period)?.value ?? base.period,
      limits: Object.fromEntries(Object.entries(v.limits ?? {}).filter(([id, n]) => valid(id) && [3, 5, 10, 20].includes(Number(n))).map(([id,n]) => [id, Number(n)])) };
  } catch { return base; }
}
export function moveWidget(order: string[], from: string, to: string): string[] {
  const result = [...order], at = result.indexOf(from), target = result.indexOf(to);
  if (at < 0 || target < 0) return result;
  result.splice(at, 1); result.splice(target, 0, from); return result;
}
export function analyticsLink(period: string, from: string, to: string, measure: string, kind?: string) {
  const query = new URLSearchParams({ dashboard: "1", period, from, until: to, measure });
  if (kind) query.set("kind", kind);
  return `/requests?${query}`;
}
