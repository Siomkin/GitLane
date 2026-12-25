// Lightweight hook so test setup files can reset the i18n singleton after each
// test without eagerly importing i18next, react-i18next, React, and the English
// locale catalog into every pure-logic test file that never touches i18n.
let resetHook: (() => void) | null = null;

export function registerLocaleReset(fn: () => void): void {
  resetHook = fn;
}

export function resetRegisteredLocale(): void {
  resetHook?.();
}
