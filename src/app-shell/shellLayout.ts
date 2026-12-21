// The main grid's shape — the single encoding of decisions `App` used to
// restate inline. `deriveShellLayout` collapses the center-view key to the grid
// arm; `shellLayoutColumns` is the ONE place each arm's `grid-template-columns`
// lives, so the template and the JSX dispatch in `App.tsx` are both driven off
// the same key and cannot drift apart. The screen ladder (summary →
// missing-repo → restoring → onboarding, plus which of those the raised
// onboarding overlay may cover) is not here: `shellView.ts` owns it, and a
// second copy would be dead the moment the two disagreed.

import { isNavSidebarDocked, type CenterViewKey } from "@/store/centerView";
import {
  NAV_SIDEBAR_DEFAULT_WIDTH,
  NAV_SIDEBAR_MIN_WIDTH,
  RIGHT_RAIL_WIDTH,
} from "@/store/ui/panels";

export type ShellLayout = "conflict" | "pulls" | "inspect" | "inspect-pinned";

export interface ShellLayoutInput {
  /** The derived center-view key (see [`deriveCenterView`]). */
  view: CenterViewKey;
  /** Whether the branch navigator is docked as a persistent left sidebar. */
  navPinned?: boolean;
}

/** Conflict resolution takes over the whole center; the PR view is two-pane
 * (docked list + detail); everything else is center workspace + right
 * inspector, flanked on the left by the pinned branch sidebar only on history. */
export function deriveShellLayout(input: ShellLayoutInput): ShellLayout {
  if (input.view === "conflict") return "conflict";
  if (input.view === "pulls") return "pulls";
  return isNavSidebarDocked(input.view, input.navPinned === true) ? "inspect-pinned" : "inspect";
}

export interface ShellLayoutColumnsInput {
  /** Docked PR-list width (ui store `leftWidth`, user-resizable). */
  leftWidth: number;
  /** Right inspector width (ui store `rightWidth`, user-resizable). */
  rightWidth: number;
  /** Docked branch-navigator width (ui store `navSidebarWidth`, user-resizable). */
  navSidebarWidth?: number;
  /** Whether the right inspector panel is collapsed into the 44px slim rail. */
  rightPanelCollapsed?: boolean;
}

/** The grid columns for a layout arm. The inspector honors the user's manual
 * width on roomy windows, then clamps with the viewport so narrow review
 * layouts stay usable without reserving a hidden blank column. */
export function shellLayoutColumns(
  layout: ShellLayout,
  {
    leftWidth,
    rightWidth,
    navSidebarWidth = NAV_SIDEBAR_DEFAULT_WIDTH,
    rightPanelCollapsed = false,
  }: ShellLayoutColumnsInput,
): string {
  const rightTrack = rightPanelCollapsed
    ? `${RIGHT_RAIL_WIDTH}px`
    : `clamp(280px, 34vw, ${rightWidth}px)`;
  switch (layout) {
    case "conflict":
      return "minmax(0,1fr)";
    case "pulls":
      return `${leftWidth}px 6px minmax(0,1fr)`;
    case "inspect":
      return `minmax(0,1fr) 6px ${rightTrack}`;
    case "inspect-pinned": {
      const leftTrack = `clamp(${NAV_SIDEBAR_MIN_WIDTH}px, calc(100% - ${rightTrack} - 312px), ${navSidebarWidth}px)`;
      return `${leftTrack} 6px minmax(0,1fr) 6px ${rightTrack}`;
    }
  }
}
