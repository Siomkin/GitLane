// What `menu.tsx` and `popover.tsx` share: where popups are portaled, and
// closing them when the window loses focus.

import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "@/lib/cn";

/** Background, border and shadow of a floating panel. `cn` does not resolve
 * conflicting utilities, so a caller picks a surface instead of overriding one. */
export const POPUP_SURFACE =
  "rounded-xl border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.42)] dark:border-white/10 dark:bg-neutral-800";

/** The same, on the design-token palette. */
export const POPUP_TOKEN_SURFACE =
  "rounded-xl border border-[var(--border2)] bg-[var(--bg)] text-[var(--text)] shadow-[var(--shadow-pop)] dark:bg-[var(--elev)]";

type Container = PopoverPrimitive.Portal.Props["container"];

/** Theme and accent are scoped to `.gp-root`, so a popup portaled to `body`
 * would always render light and un-accented. */
export function usePortalContainer(container?: Container): Container {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setRoot(document.querySelector<HTMLElement>(".gp-root") ?? document.body);
  }, []);
  return container !== undefined ? container : root;
}

/** Base UI keeps a popup open when the user switches to another application. */
export function CloseOnWindowBlur({
  actions,
}: {
  actions: RefObject<{ close: () => void } | null>;
}): ReactNode {
  useEffect(() => {
    const onBlur = () => actions.current?.close();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [actions]);
  return null;
}

export function mergeClassName<TState>(
  base: string,
  extra: string | ((state: TState) => string | undefined) | undefined,
): string | ((state: TState) => string) {
  if (typeof extra === "function") return (state) => cn(base, extra(state));
  return cn(base, extra);
}
