// Vitest setup for the `node` project — pure-logic *.test.ts files that never
// touch the DOM. Installs the localStorage shim and resets the i18n singleton
// to `"en"` after each test only when the test file actually loaded i18n.
import { afterEach } from "vitest";
import { resetRegisteredLocale } from "@/lib/i18n/testReset";
import { installLocalStorage } from "./local-storage";

installLocalStorage();

afterEach(() => {
  resetRegisteredLocale();
});
