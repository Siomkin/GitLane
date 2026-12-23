// Resizable pane and column widths. Every one is a drag-clamped number, so the
// clamps live here beside the field they bound rather than at the call site.
import { CONFLICT_VIEWS, type ConflictView } from "@/lib/ui";
import { persistedKeys, type SliceSet } from "./slice";

export const NAV_SIDEBAR_DEFAULT_WIDTH = 300;
export const NAV_SIDEBAR_MIN_WIDTH = 250;
export const NAV_SIDEBAR_MAX_WIDTH = 520;
export const RIGHT_RAIL_WIDTH = 44;
export const GRAPH_COL_WIDTH_LIMITS = { min: 48, max: 640 } as const;

export interface PanelWidthsSlice {
  leftWidth: number;
  rightWidth: number;
  /** Whether the right inspector panel is collapsed into the 44px slim rail. */
  rightPanelCollapsed: boolean;
  /** Whether the conflicted-files list is folded into the editor header. */
  conflictListCollapsed: boolean;
  /** Open the next unresolved file after staging one. */
  conflictAutoNext: boolean;
  /** The conflict editor the user last picked. */
  conflictView: ConflictView;
  /** Docked branch-navigator sidebar width. Global, persisted. */
  navSidebarWidth: number;
  /** Graph column width, keyed by normalized repo path. */
  graphWidthsByRepo: Record<string, number>;

  adjustLeftWidth: (dx: number) => void;
  adjustRightWidth: (dx: number) => void;
  setRightPanelCollapsed: (collapsed: boolean) => void;
  toggleRightPanelCollapsed: () => void;
  toggleConflictListCollapsed: () => void;
  toggleConflictAutoNext: () => void;
  setConflictView: (view: ConflictView) => void;
  adjustNavSidebarWidth: (dx: number) => void;
  setRepoGraphWidth: (repoPath: string, w: number) => void;
}

/** All of them: a width or panel-collapse choice is a view preference. */
const PERSISTED = [
  "leftWidth",
  "rightWidth",
  "rightPanelCollapsed",
  "conflictListCollapsed",
  "conflictAutoNext",
  "conflictView",
  "navSidebarWidth",
  "graphWidthsByRepo",
] as const;

export const persistedPanelWidths = (s: PanelWidthsSlice) => persistedKeys(s, PERSISTED);

const clamp = (min: number, max: number, value: number) => Math.max(min, Math.min(max, value));

export function sanitizeNavSidebarWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return NAV_SIDEBAR_DEFAULT_WIDTH;
  }
  return clamp(NAV_SIDEBAR_MIN_WIDTH, NAV_SIDEBAR_MAX_WIDTH, value);
}

export function sanitizeRightPanelCollapsed(value: unknown): boolean {
  return value === true;
}

export const sanitizeConflictListCollapsed = (value: unknown): boolean => value === true;

/** On unless the user turned it off. */
export const sanitizeConflictAutoNext = (value: unknown): boolean => value !== false;

export const sanitizeConflictView = (value: unknown): ConflictView =>
  CONFLICT_VIEWS.find((view) => view === value) ?? "three-way";

export function createPanelWidthsSlice(set: SliceSet<PanelWidthsSlice>): PanelWidthsSlice {
  return {
    leftWidth: 300,
    rightWidth: 374,
    rightPanelCollapsed: false,
    conflictListCollapsed: false,
    conflictAutoNext: true,
    conflictView: "three-way",
    navSidebarWidth: NAV_SIDEBAR_DEFAULT_WIDTH,
    graphWidthsByRepo: {},

    adjustLeftWidth: (dx) => set((s) => ({ leftWidth: clamp(200, 460, s.leftWidth + dx) })),
    adjustRightWidth: (dx) => set((s) => ({ rightWidth: clamp(280, 560, s.rightWidth + dx) })),
    setRightPanelCollapsed: (collapsed) =>
      set((s) => (s.rightPanelCollapsed === collapsed ? s : { rightPanelCollapsed: collapsed })),
    toggleRightPanelCollapsed: () =>
      set((s) => ({ rightPanelCollapsed: !s.rightPanelCollapsed })),
    toggleConflictListCollapsed: () =>
      set((s) => ({ conflictListCollapsed: !s.conflictListCollapsed })),
    toggleConflictAutoNext: () => set((s) => ({ conflictAutoNext: !s.conflictAutoNext })),
    setConflictView: (view) => set({ conflictView: view }),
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
