import { useEffect, useLayoutEffect, useRef } from "react";

/** Mount at the end of a batch. A new batch gets a new boundary key. */
export function ScrollBoundary({ onReach }: { onReach: () => void }) {
  const marker = useRef<HTMLDivElement>(null);
  const latest = useRef(onReach);
  useLayoutEffect(() => { latest.current = onReach; });
  useEffect(() => {
    const element = marker.current;
    if (!element) return;
    let active = true;
    function reach() {
      if (!active) return;
      active = false;
      latest.current();
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) reach();
    }, { rootMargin: "0px 0px 160px 0px" });
    observer.observe(element);
    return () => { active = false; observer.disconnect(); };
  }, []);
  return <div ref={marker} aria-hidden="true" style={{ height: 1 }} />;
}
