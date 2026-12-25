// Vitest setup for the `node` project — pure-logic *.test.ts files that never
// touch the DOM. Installs the localStorage shim and resets the i18n singleton
// to `"en"` after each test only when the test file actually loaded i18n. Most
// node files share a worker's modules and globals, so clear storage and spies too.
import { afterEach, vi } from "vitest";
import { resetRegisteredLocale } from "@/lib/i18n/testReset";
import { installLocalStorage } from "./local-storage";

installLocalStorage();

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  resetRegisteredLocale();
});
