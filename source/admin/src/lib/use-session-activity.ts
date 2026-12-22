import { useEffect, useRef } from "react";

const CHECK_INTERVAL_MS = 30_000;
const REPORT_INTERVAL_MS = 10_000;
const interactionEvents = ["pointerdown", "keydown", "wheel"] as const;

/** GET проверяет срок, POST передаёт отметку о действии человека. */
export function useSessionActivity(
  enabled: boolean,
  request: (method: "GET" | "POST") => Promise<unknown>,
) {
  const latest = useRef(request);
  useEffect(() => { latest.current = request; }, [request]);

  useEffect(() => {
    if (!enabled) return;
    let lastReport = -Infinity;
    let lastInteraction = -Infinity;
    let pending: number | undefined;
    function send(method: "GET" | "POST") {
      // Просрочку обрабатывает клиент API, а сетевой сбой не считается выходом.
      void latest.current(method).catch(() => {});
    }
    function report() {
      pending = undefined;
      const now = Date.now();
      // После сна компьютера отложенный таймер может сработать с опозданием.
      if (document.hidden || now - lastInteraction > REPORT_INTERVAL_MS) return;
      lastReport = now;
      send("POST");
    }
    function interact(event: Event) {
      if (!event.isTrusted || document.hidden ||
          (event.type === "keydown" && (event as KeyboardEvent).repeat)) return;
      lastInteraction = Date.now();
      const delay = REPORT_INTERVAL_MS - (lastInteraction - lastReport);
      if (pending !== undefined) return;
      if (delay <= 0) report();
      else pending = window.setTimeout(report, delay);
    }
    function check() {
      if (!document.hidden) send("GET");
    }
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", check);
    for (const event of interactionEvents) {
      window.addEventListener(event, interact, { capture: true, passive: true });
    }
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(pending);
      document.removeEventListener("visibilitychange", check);
      for (const event of interactionEvents) window.removeEventListener(event, interact, true);
    };
  }, [enabled]);
}
