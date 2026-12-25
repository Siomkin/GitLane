// Vitest setup for the `node` project — pure-logic *.test.ts files that never
// touch the DOM. Installs the localStorage shim and initializes the i18n
// singleton to `"en"` so pure tests never depend on the host OS locale.
import { afterEach } from "vitest";
import { resetToDefaultLocale } from "@/lib/i18n/instance";
import { installLocalStorage } from "./local-storage";

installLocalStorage();

afterEach(() => {
  localStorage.clear();
  resetToDefaultLocale();
});
