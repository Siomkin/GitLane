// Vitest setup for the `dom` project (happy-dom) — runs before each DOM test file.
//
// 1. Registers jest-dom matchers on Vitest's `expect` (the `/vitest` entry also
//    augments the type, so `toBeInTheDocument()` etc. typecheck without globals).
// 2. Unmounts React trees rendered with `@testing-library/react` after each test
//    so tests stay isolated even with `globals: false`.
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup, configure } from "@testing-library/react";
import { resetToDefaultLocale } from "@/lib/i18n/instance";
import { installLocalStorage } from "./local-storage";

// Match vitest's generous testTimeout headroom: under heavy CI concurrency a
// lazy import (e.g. MarkdownRenderer) or effect flush can exceed RTL's 1s
// default and flake unrelated PRs.
configure({ asyncUtilTimeout: 5_000 });

// TanStack Virtual uses a debounced timer fallback when native `scrollend`
// support is absent. The DOM environment tears down `window` after each test
// file, so a pending fallback can fire after cleanup and surface as an unrelated
// `window is not defined` unhandled error. Mark the event as supported so
// virtualized tests follow the event-driven path instead.
if (typeof window !== "undefined" && !("onscrollend" in window)) {
  Object.defineProperty(window, "onscrollend", {
    value: null,
    configurable: true,
    writable: true,
  });
}

// Base UI keeps a closing popup mounted until its exit animation ends, which it
// checks a frame later. Unmount it in the same tick instead.
(globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED = true;

// `findBy*` and `waitFor` give up after 1s by default, which a lazily imported
// chunk (Markdown) can exceed on a busy CI box. A test that passes is no slower.
configure({ asyncUtilTimeout: 5_000 });

// In-memory localStorage for the persisted Zustand store — see local-storage.ts.
installLocalStorage();

// happy-dom exposes `navigator.clipboard` as a getter-only accessor, so tests
// that swap in a mock via `Object.assign(navigator, { clipboard })` throw
// ("Cannot set property clipboard … which has only a getter"). Redefine it as a
// writable, configurable data property so both the `Object.assign` and
// `Object.defineProperty` mock patterns work (jsdom left it plainly assignable).
Object.defineProperty(navigator, "clipboard", {
  value: navigator.clipboard,
  writable: true,
  configurable: true,
});

afterEach(() => {
  cleanup();
  resetToDefaultLocale();
});
