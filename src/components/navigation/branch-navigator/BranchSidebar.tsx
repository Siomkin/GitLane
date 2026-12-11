import { useTranslation } from "react-i18next";
import { useUi } from "@/store/ui";
import { BranchNavigator, NavMode } from "./BranchNavigator";

/** Width below which the docked sidebar collapses its category rail to the
 * 37px icon-only rail so the ref list stays readable on narrow widths. */
export const NAV_SIDEBAR_COMPACT_THRESHOLD = 440;

/** Persistent docked branch sidebar rendered in the workspace grid when pinned.
 * Uses the same `<aside>` card chrome as `LeftPanel` (PR list). */
export function BranchSidebar() {
  const { t } = useTranslation("navigation");
  const navSidebarWidth = useUi((s) => s.navSidebarWidth);

  return (
    <aside
      aria-label={t("navigator.sidebarAriaLabel")}
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800"
    >
      <BranchNavigator
        mode={NavMode.Docked}
        compact={navSidebarWidth < NAV_SIDEBAR_COMPACT_THRESHOLD}
      />
    </aside>
  );
}
