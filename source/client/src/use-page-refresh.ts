import { useEffect, useLayoutEffect, useRef } from "react";

export const PAGE_REFRESH_EVENT = "cabinet:refresh-page";

/** Обновляет данные без перемонтирования страницы и потери черновиков. */
export function usePageRefresh(
  refresh: () => unknown | Promise<unknown>,
  enabled: boolean | (() => boolean) = true,
  refreshOnDemand = refresh,
) {
  const latest = useRef({ refresh, enabled, refreshOnDemand });
  useLayoutEffect(() => { latest.current = { refresh, enabled, refreshOnDemand }; });
  useEffect(() => {
    let running = false;
    const run = async (onDemand = false) => {
      const current = latest.current;
      if (document.hidden || running || !(typeof current.enabled === "function" ? current.enabled() : current.enabled)) return;
      running = true;
      try {
        await (onDemand ? current.refreshOnDemand : current.refresh)();
      } catch {
        // Загрузчики страниц показывают ошибку; следующая попытка — через минуту.
      } finally {
        running = false;
      }
    };
    const refreshPage = () => { void run(); };
    const refreshManually = () => { void run(true); };
    const timer = window.setInterval(refreshPage, 60000);
    window.addEventListener(PAGE_REFRESH_EVENT, refreshManually);
    document.addEventListener("visibilitychange", refreshPage);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(PAGE_REFRESH_EVENT, refreshManually);
      document.removeEventListener("visibilitychange", refreshPage);
    };
  }, []);
}
