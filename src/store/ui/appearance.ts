// Theme, density, and the per-identity colours the graph paints with. All of it
// is a user preference, so all of it persists and none of it resets on a repo
// switch.
import type { AccentColor } from "@/lib/accent";
import {
  DEFAULT_COMMIT_AVATAR_STYLE,
  sanitizeAvatarSeed,
  sanitizeCommitAvatarStyle,
  sanitizeIdentityAvatarSeeds,
  type CommitAvatarStyle,
} from "@/lib/commitAvatars";
import {
  sanitizeLanguagePreference,
  type LanguagePreference,
  type SupportedLocale,
} from "@/lib/i18n/locales";
import type { Theme } from "@/lib/theme";
import {
  ChangesView,
  FileListSort,
  FileListView,
  StagingGroupBy,
  StagingOrder,
  StagingSection,
  TrackedOrder,
  type StagingSectionKey,
} from "@/lib/ui";
import { persistedKeys, type SliceSet } from "./slice";

export type { CommitAvatarStyle, LanguagePreference, StagingSectionKey, SupportedLocale, Theme };
export {
  DEFAULT_COMMIT_AVATAR_STYLE,
  sanitizeAvatarSeed,
  sanitizeCommitAvatarStyle,
  sanitizeIdentityAvatarSeeds,
};
export type Density = "Comfortable" | "Compact";

const STAGING_SECTION_KEYS = Object.values(StagingSection);

export function sanitizeFileListView(value: unknown): FileListView {
  return value === FileListView.Tree ? FileListView.Tree : FileListView.Path;
}

export function sanitizeChangesView(value: unknown): ChangesView {
  return value === ChangesView.Include ? ChangesView.Include : ChangesView.Staging;
}

export function sanitizeFileListSort(value: unknown): FileListSort {
  return value === FileListSort.Name ? FileListSort.Name : FileListSort.Path;
}

export function sanitizeStagingGroupBy(value: unknown): StagingGroupBy {
  return value === StagingGroupBy.TrackedUntracked
    ? StagingGroupBy.TrackedUntracked
    : StagingGroupBy.StagedUnstaged;
}

export function sanitizeStagingOrder(value: unknown): StagingOrder {
  return value === StagingOrder.StagedFirst
    ? StagingOrder.StagedFirst
    : StagingOrder.UnstagedFirst;
}

export function sanitizeTrackedOrder(value: unknown): TrackedOrder {
  return value === TrackedOrder.UntrackedFirst
    ? TrackedOrder.UntrackedFirst
    : TrackedOrder.TrackedFirst;
}

/** Restored staging-section collapse map: unknown keys, non-boolean values,
 * or non-object payloads degrade safely to all sections expanded. */
export function sanitizeCollapsedStagingSections(
  value: unknown,
): Partial<Record<StagingSectionKey, true>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Partial<Record<StagingSectionKey, true>> = {};
  for (const key of STAGING_SECTION_KEYS) {
    if (Object.prototype.hasOwnProperty.call(value, key) && Reflect.get(value, key) === true) {
      result[key] = true;
    }
  }
  return result;
}

export interface AppearanceSlice {
  theme: Theme;
  accent: AccentColor;
  density: Density;
  /** Preferred UI language (`"system"` follows OS preferred languages). */
  language: LanguagePreference;
  /** Paint author initials / bundled agent marks on commit nodes. When false,
   * GraphLayer bypasses identity resolution and paints the classic dots. */
  showCommitNodeIcons: boolean;
  /** Human commit-author avatar style (`"initials"` default, or one of the 7
   * curated CC0 local DiceBear styles). */
  commitAvatarStyle: CommitAvatarStyle;
  /** Optional global avatar seed combined with every human author's normalized
   * identity key (unless overridden per identity). */
  commitAvatarSeed: string;
  /** Optional per-identity avatar seed overrides keyed by lower-cased email. */
  identityAvatarSeeds: Record<string, string>;
  /** User-chosen identity colours, keyed by lower-cased email. Overrides the
   * deterministic `identityColor` hash wherever a person's avatar is painted
   * (graph node, hover card, commit People rows, author block). */
  identityColors: Record<string, string>;
  /** How file lists are grouped. Shared across the commit / working /
   * merged-selection inspectors and the stacked "review all" ordering so
   * switching in one place is reflected everywhere. */
  fileListView: FileListView;
  /** Changes tab view: Staging area (default) or Include. Read anything that is
   * not `ChangesView.Include` as Staging area, so a corrupt saved value degrades to it. */
  changesView: ChangesView;
  /** Flat-list sort order (`"path"` default, `"name"` case-insensitive basename). */
  fileListSort: FileListSort;
  /** Staging-area grouping mode (`"stagedUnstaged"` default, `"trackedUntracked"`). */
  stagingGroupBy: StagingGroupBy;
  /** Section order for `StagedUnstaged` grouping. */
  stagingOrder: StagingOrder;
  /** Section order for `TrackedUntracked` grouping. */
  trackedOrder: TrackedOrder;
  /** Collapsed Staging-area sections (`unstaged`, `staged`, `tracked`, `untracked`) → true.
   * Global, persisted across repositories and restarts. */
  collapsedStagingSections: Partial<Record<StagingSectionKey, true>>;

  setTheme: (theme: Theme) => void;
  setAccent: (accent: AccentColor) => void;
  setDensity: (density: Density) => void;
  setLanguage: (language: LanguagePreference) => void;
  setFileListView: (view: FileListView) => void;
  setChangesView: (view: ChangesView) => void;
  setFileListSort: (sort: FileListSort) => void;
  setStagingGroupBy: (groupBy: StagingGroupBy) => void;
  setStagingOrder: (order: StagingOrder) => void;
  setTrackedOrder: (order: TrackedOrder) => void;
  toggleStagingSection: (section: StagingSectionKey) => void;
  setShowCommitNodeIcons: (show: boolean) => void;
  setCommitAvatarStyle: (style: CommitAvatarStyle) => void;
  setCommitAvatarSeed: (seed: string) => void;
  /** Set (non-empty seed) or clear (null/empty) the avatar seed override for an email. */
  setIdentityAvatarSeed: (email: string, seed: string | null) => void;
  /** Set (colour) or clear (null) the custom colour for an email. */
  setIdentityColor: (email: string, color: string | null) => void;
}

const PERSISTED = [
  "theme",
  "accent",
  "density",
  "language",
  "showCommitNodeIcons",
  "commitAvatarStyle",
  "commitAvatarSeed",
  "identityAvatarSeeds",
  "identityColors",
  "fileListView",
  "changesView",
  "fileListSort",
  "stagingGroupBy",
  "stagingOrder",
  "trackedOrder",
  "collapsedStagingSections",
] as const;

export const persistedAppearance = (s: AppearanceSlice) => persistedKeys(s, PERSISTED);

export function createAppearanceSlice(set: SliceSet<AppearanceSlice>): AppearanceSlice {
  return {
    theme: "system",
    accent: "green",
    density: "Compact",
    language: "system",
    showCommitNodeIcons: true,
    commitAvatarStyle: DEFAULT_COMMIT_AVATAR_STYLE,
    commitAvatarSeed: "",
    identityAvatarSeeds: {},
    identityColors: {},
    fileListView: FileListView.Path,
    changesView: ChangesView.Staging,
    fileListSort: FileListSort.Path,
    stagingGroupBy: StagingGroupBy.StagedUnstaged,
    stagingOrder: StagingOrder.UnstagedFirst,
    trackedOrder: TrackedOrder.TrackedFirst,
    collapsedStagingSections: {},

    setTheme: (theme) => set({ theme }),
    setAccent: (accent) => set({ accent }),
    setDensity: (density) => set({ density }),
    setLanguage: (language) => set({ language: sanitizeLanguagePreference(language) }),
    setFileListView: (view) =>
      set((s) => {
        const next = sanitizeFileListView(view);
        return s.fileListView === next ? s : { fileListView: next };
      }),
    setChangesView: (view) =>
      set((s) => {
        const next = sanitizeChangesView(view);
        return s.changesView === next ? s : { changesView: next };
      }),
    setFileListSort: (sort) =>
      set((s) => {
        const next = sanitizeFileListSort(sort);
        return s.fileListSort === next ? s : { fileListSort: next };
      }),
    setStagingGroupBy: (groupBy) =>
      set((s) => {
        const next = sanitizeStagingGroupBy(groupBy);
        return s.stagingGroupBy === next ? s : { stagingGroupBy: next };
      }),
    setStagingOrder: (order) =>
      set((s) => {
        const next = sanitizeStagingOrder(order);
        return s.stagingOrder === next ? s : { stagingOrder: next };
      }),
    setTrackedOrder: (order) =>
      set((s) => {
        const next = sanitizeTrackedOrder(order);
        return s.trackedOrder === next ? s : { trackedOrder: next };
      }),
    toggleStagingSection: (section) =>
      set((s) => {
        const next = { ...s.collapsedStagingSections };
        if (next[section]) delete next[section];
        else next[section] = true;
        return { collapsedStagingSections: next };
      }),
    setShowCommitNodeIcons: (show) => set({ showCommitNodeIcons: show }),
    setCommitAvatarStyle: (style) =>
      set({ commitAvatarStyle: sanitizeCommitAvatarStyle(style) }),
    setCommitAvatarSeed: (seed) =>
      set({ commitAvatarSeed: sanitizeAvatarSeed(seed) }),
    setIdentityAvatarSeed: (email, seed) =>
      set((s) => {
        const key = email.trim().toLowerCase();
        if (!key) return {};
        const next = { ...s.identityAvatarSeeds };
        const cleaned = typeof seed === "string" ? sanitizeAvatarSeed(seed.trim()) : "";
        if (cleaned) next[key] = cleaned;
        else delete next[key];
        return { identityAvatarSeeds: next };
      }),
    setIdentityColor: (email, color) =>
      set((s) => {
        const key = email.trim().toLowerCase();
        if (!key) return {};
        const next = { ...s.identityColors };
        if (color) next[key] = color;
        else delete next[key];
        return { identityColors: next };
      }),
  };
}
