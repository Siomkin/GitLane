// Commit-history column visibility and widths. All fields are global user view
// preferences, so they persist across restarts and survive repo switches.
import { persistedKeys, type SliceSet } from "./slice";

export const GraphColumnId = {
  BranchTag: "branchTag",
  Graph: "graph",
  Message: "message",
  Author: "author",
  Date: "date",
  Sha: "sha",
} as const;
export type GraphColumnId = (typeof GraphColumnId)[keyof typeof GraphColumnId];

/** Canonical display order of commit-history columns. */
export const GRAPH_COLUMN_ORDER: readonly GraphColumnId[] = [
  GraphColumnId.BranchTag,
  GraphColumnId.Graph,
  GraphColumnId.Message,
  GraphColumnId.Author,
  GraphColumnId.Date,
  GraphColumnId.Sha,
];

export type GraphColumnVisibility = Record<GraphColumnId, boolean>;

export type ResizableGraphColumnId =
  | typeof GraphColumnId.BranchTag
  | typeof GraphColumnId.Author
  | typeof GraphColumnId.Date
  | typeof GraphColumnId.Sha;

export type GraphColumnWidths = Record<ResizableGraphColumnId, number>;

export const DEFAULT_GRAPH_COLUMNS: GraphColumnVisibility = {
  branchTag: false,
  graph: true,
  message: true,
  author: false,
  date: true,
  sha: false,
};

export const DEFAULT_GRAPH_COLUMN_WIDTHS: GraphColumnWidths = {
  branchTag: 140,
  author: 116,
  date: 128,
  sha: 72,
};

export const DEFAULT_GRAPH_DATE_SHOW_TIME = false;

export const GRAPH_COLUMN_WIDTH_LIMITS: Record<
  ResizableGraphColumnId,
  { min: number; max: number }
> = {
  branchTag: { min: 88, max: 320 },
  author: { min: 80, max: 260 },
  date: { min: 64, max: 220 },
  sha: { min: 64, max: 140 },
};

const RESIZABLE_COLUMNS: readonly ResizableGraphColumnId[] = [
  GraphColumnId.BranchTag,
  GraphColumnId.Author,
  GraphColumnId.Date,
  GraphColumnId.Sha,
];

const clamp = (min: number, max: number, value: number) =>
  Math.max(min, Math.min(max, Math.round(value)));

export function isDefaultGraphColumns(visibility: GraphColumnVisibility): boolean {
  for (const id of GRAPH_COLUMN_ORDER) {
    if (visibility[id] !== DEFAULT_GRAPH_COLUMNS[id]) return false;
  }
  return true;
}

export function isDefaultGraphColumnWidths(widths: GraphColumnWidths): boolean {
  for (const id of RESIZABLE_COLUMNS) {
    if (widths[id] !== DEFAULT_GRAPH_COLUMN_WIDTHS[id]) return false;
  }
  return true;
}

export function isDefaultGraphColumnPrefs(
  visibility: GraphColumnVisibility,
  widths: GraphColumnWidths,
  dateShowTime: boolean = DEFAULT_GRAPH_DATE_SHOW_TIME,
): boolean {
  return (
    isDefaultGraphColumns(visibility) &&
    isDefaultGraphColumnWidths(widths) &&
    dateShowTime === DEFAULT_GRAPH_DATE_SHOW_TIME
  );
}

export function visibleGraphColumnCount(visibility: GraphColumnVisibility): number {
  let count = 0;
  for (const id of GRAPH_COLUMN_ORDER) {
    if (visibility[id]) count += 1;
  }
  return count;
}

/** At least one column must remain visible so the history list can never go blank. */
export function canToggleGraphColumn(
  visibility: GraphColumnVisibility,
  id: GraphColumnId,
): boolean {
  return !visibility[id] || visibleGraphColumnCount(visibility) > 1;
}

export function sanitizeGraphColumns(raw: unknown): GraphColumnVisibility {
  const rec =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const next: GraphColumnVisibility = {
    branchTag: typeof rec.branchTag === "boolean" ? rec.branchTag : DEFAULT_GRAPH_COLUMNS.branchTag,
    graph: typeof rec.graph === "boolean" ? rec.graph : DEFAULT_GRAPH_COLUMNS.graph,
    message: typeof rec.message === "boolean" ? rec.message : DEFAULT_GRAPH_COLUMNS.message,
    author: typeof rec.author === "boolean" ? rec.author : DEFAULT_GRAPH_COLUMNS.author,
    date: typeof rec.date === "boolean" ? rec.date : DEFAULT_GRAPH_COLUMNS.date,
    sha: typeof rec.sha === "boolean" ? rec.sha : DEFAULT_GRAPH_COLUMNS.sha,
  };
  return visibleGraphColumnCount(next) > 0 ? next : { ...DEFAULT_GRAPH_COLUMNS };
}

export function sanitizeGraphColumnWidths(raw: unknown): GraphColumnWidths {
  const rec =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const next = { ...DEFAULT_GRAPH_COLUMN_WIDTHS };
  for (const id of RESIZABLE_COLUMNS) {
    const val = rec[id];
    if (typeof val === "number" && Number.isFinite(val)) {
      const { min, max } = GRAPH_COLUMN_WIDTH_LIMITS[id];
      next[id] = clamp(min, max, val);
    }
  }
  return next;
}

export function sanitizeGraphDateShowTime(raw: unknown): boolean {
  return typeof raw === "boolean" ? raw : DEFAULT_GRAPH_DATE_SHOW_TIME;
}

export function sanitizeGraphDateWidthCustomized(
  raw: unknown,
  widths: GraphColumnWidths,
): boolean {
  if (typeof raw === "boolean") return raw;
  return widths.date !== DEFAULT_GRAPH_COLUMN_WIDTHS.date;
}

export interface GraphColumnsSlice {
  graphColumns: GraphColumnVisibility;
  graphColumnWidths: GraphColumnWidths;
  graphDateShowTime: boolean;
  graphDateWidthCustomized: boolean;

  toggleGraphColumn: (id: GraphColumnId) => void;
  toggleGraphDateShowTime: () => void;
  setGraphColumnWidth: (id: ResizableGraphColumnId, width: number) => void;
  resetGraphColumns: () => void;
}

const PERSISTED = [
  "graphColumns",
  "graphColumnWidths",
  "graphDateShowTime",
  "graphDateWidthCustomized",
] as const;

export const persistedGraphColumns = (s: GraphColumnsSlice) => persistedKeys(s, PERSISTED);

export function createGraphColumnsSlice(set: SliceSet<GraphColumnsSlice>): GraphColumnsSlice {
  return {
    graphColumns: { ...DEFAULT_GRAPH_COLUMNS },
    graphColumnWidths: { ...DEFAULT_GRAPH_COLUMN_WIDTHS },
    graphDateShowTime: DEFAULT_GRAPH_DATE_SHOW_TIME,
    graphDateWidthCustomized: false,

    toggleGraphColumn: (id) =>
      set((s) => {
        if (!canToggleGraphColumn(s.graphColumns, id)) return s;
        return {
          graphColumns: { ...s.graphColumns, [id]: !s.graphColumns[id] },
        };
      }),

    toggleGraphDateShowTime: () =>
      set((s) => ({
        graphDateShowTime: !s.graphDateShowTime,
      })),

    setGraphColumnWidth: (id, width) =>
      set((s) => {
        if (!Number.isFinite(width)) return s;
        const { min, max } = GRAPH_COLUMN_WIDTH_LIMITS[id];
        const clamped = clamp(min, max, width);
        const marksDateCustom = id === GraphColumnId.Date && !s.graphDateWidthCustomized;
        if (s.graphColumnWidths[id] === clamped && !marksDateCustom) return s;
        return {
          graphColumnWidths: { ...s.graphColumnWidths, [id]: clamped },
          ...(marksDateCustom ? { graphDateWidthCustomized: true } : {}),
        };
      }),

    resetGraphColumns: () =>
      set({
        graphColumns: { ...DEFAULT_GRAPH_COLUMNS },
        graphColumnWidths: { ...DEFAULT_GRAPH_COLUMN_WIDTHS },
        graphDateShowTime: DEFAULT_GRAPH_DATE_SHOW_TIME,
        graphDateWidthCustomized: false,
      }),
  };
}
