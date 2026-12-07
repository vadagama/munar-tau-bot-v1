import { act } from "@testing-library/react";
import { vi } from "vitest";

export function mockTableScroll() {
  let intersect = () => {};
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      intersect = () => callback([{ isIntersecting: true }]);
    }
    observe() {}
    disconnect() {}
  });
  return () => act(intersect);
}
