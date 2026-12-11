import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useUi } from "@/store/ui";
import { BranchNavigator, NavMode } from "./BranchNavigator";

/** Width below which the docked sidebar collapses its category rail to the
 * 37px icon-only rail so the ref list stays readable on narrow widths. */
export const NAV_SIDEBAR_COMPACT_THRESHOLD = 440;

/** Persistent docked branch sidebar rendered in the workspace grid when pinned.
 * Uses the same `<aside>` card chrome as `LeftPanel` (PR list) and observes its
 * actual rendered width so CSS width clamping on narrow viewports still switches
 * the category rail to compact mode. */
export function BranchSidebar() {
  const { t } = useTranslation("navigation");
  const navSidebarWidth = useUi((s) => s.navSidebarWidth);
  const asideRef = useRef<HTMLElement>(null);
  const [observedWidth, setObservedWidth] = useState(0);

  useEffect(() => {
    const element = asideRef.current;
    if (!element) return;
    const measure = (entry?: ResizeObserverEntry) => {
      const borderWidth = entry?.borderBoxSize?.[0]?.inlineSize ?? 0;
      const rectWidth = element.getBoundingClientRect().width;
      const contentWidth = entry?.contentRect?.width ?? 0;
      const width = borderWidth || rectWidth || contentWidth;
      setObservedWidth(width > 0 ? width : 0);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      measure(entries[0]);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const effectiveWidth = observedWidth > 0 ? observedWidth : navSidebarWidth;

  return (
    <aside
      ref={asideRef}
      aria-label={t("navigator.sidebarAriaLabel")}
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800"
    >
      <BranchNavigator
        mode={NavMode.Docked}
        compact={effectiveWidth < NAV_SIDEBAR_COMPACT_THRESHOLD}
      />
    </aside>
  );
}
