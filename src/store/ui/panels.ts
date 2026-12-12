// Resizable pane and column widths. Every one is a drag-clamped number, so the
// clamps live here beside the field they bound rather than at the call site.
import { persistedKeys, type SliceSet } from "./slice";

export const NAV_SIDEBAR_DEFAULT_WIDTH = 300;
export const NAV_SIDEBAR_MIN_WIDTH = 250;
export const NAV_SIDEBAR_MAX_WIDTH = 520;
export const GRAPH_COL_WIDTH_LIMITS = { min: 48, max: 640 } as const;

export interface PanelWidthsSlice {
  leftWidth: number;
  rightWidth: number;
  /** Docked branch-navigator sidebar width. Global, persisted. */
  navSidebarWidth: number;
  /** Graph column width, keyed by normalized repo path. */
  graphWidthsByRepo: Record<string, number>;

  adjustLeftWidth: (dx: number) => void;
  adjustRightWidth: (dx: number) => void;
  adjustNavSidebarWidth: (dx: number) => void;
  setRepoGraphWidth: (repoPath: string, w: number) => void;
}

/** All of them: a width the user dragged is a view preference. */
const PERSISTED = ["leftWidth", "rightWidth", "navSidebarWidth", "graphWidthsByRepo"] as const;

export const persistedPanelWidths = (s: PanelWidthsSlice) => persistedKeys(s, PERSISTED);

const clamp = (min: number, max: number, value: number) => Math.max(min, Math.min(max, value));

export function sanitizeNavSidebarWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return NAV_SIDEBAR_DEFAULT_WIDTH;
  }
  return clamp(NAV_SIDEBAR_MIN_WIDTH, NAV_SIDEBAR_MAX_WIDTH, value);
}

export function createPanelWidthsSlice(set: SliceSet<PanelWidthsSlice>): PanelWidthsSlice {
  return {
    leftWidth: 300,
    rightWidth: 374,
    navSidebarWidth: NAV_SIDEBAR_DEFAULT_WIDTH,
    graphWidthsByRepo: {},

    adjustLeftWidth: (dx) => set((s) => ({ leftWidth: clamp(200, 460, s.leftWidth + dx) })),
    adjustRightWidth: (dx) => set((s) => ({ rightWidth: clamp(280, 560, s.rightWidth + dx) })),
    adjustNavSidebarWidth: (dx) =>
      set((s) => ({
        navSidebarWidth: clamp(
          NAV_SIDEBAR_MIN_WIDTH,
          NAV_SIDEBAR_MAX_WIDTH,
          s.navSidebarWidth + dx,
        ),
      })),
    setRepoGraphWidth: (repoPath, w) =>
      set((s) => ({
        graphWidthsByRepo: {
          ...s.graphWidthsByRepo,
          [repoPath]: clamp(GRAPH_COL_WIDTH_LIMITS.min, GRAPH_COL_WIDTH_LIMITS.max, w),
        },
      })),
  };
}
