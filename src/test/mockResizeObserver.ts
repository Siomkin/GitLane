import { act } from "@testing-library/react";

interface ObserverRecord {
  cb: ResizeObserverCallback;
  targets: Set<Element>;
}

/** Install a controllable `ResizeObserver` mock for DOM tests. `unobserve()` and
 * `disconnect()` remove tracked targets so lifecycle tests catch stale
 * subscriptions. Call `restore()` in `afterEach` or `finally`. */
export function installMockResizeObserver() {
  const Original = globalThis.ResizeObserver;
  const observers: ObserverRecord[] = [];

  class MockResizeObserver {
    private readonly record: ObserverRecord;
    constructor(cb: ResizeObserverCallback) {
      this.record = { cb, targets: new Set() };
      observers.push(this.record);
    }
    observe(target: Element) {
      this.record.targets.add(target);
    }
    unobserve(target: Element) {
      this.record.targets.delete(target);
    }
    disconnect() {
      this.record.targets.clear();
    }
  }

  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

  const resize = (target: Element, width: number) => {
    const matches = observers.filter((o) => o.targets.has(target));
    if (matches.length === 0) {
      throw new Error("No active ResizeObserver is observing the target element");
    }
    act(() => {
      for (const observer of matches) {
        observer.cb(
          [{ target, contentRect: { width } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      }
    });
  };

  return {
    resize,
    restore: () => {
      globalThis.ResizeObserver = Original;
    },
  };
}
