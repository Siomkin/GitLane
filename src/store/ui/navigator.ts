// The branch-navigator dropdown, its view mode, and its per-repo pins and
// collapsed prefix groups.

import { storeLinks } from "@/store/links";
import type { SliceSet } from "./slice";
import { persistedKeys } from "./slice";

export const NavViewMode = {
  Tree: "tree",
  Flat: "flat",
} as const;
export type NavViewMode = (typeof NavViewMode)[keyof typeof NavViewMode];

const NAV_SECTION_KEYS = [
  "branches",
  "remotes",
  "worktrees",
  "tags",
  "stashes",
] as const;
export type NavSectionKey = (typeof NAV_SECTION_KEYS)[number];

export function sanitizeNavViewMode(value: unknown): NavViewMode {
  return value === NavViewMode.Flat ? NavViewMode.Flat : NavViewMode.Tree;
}

export function sanitizeNavPinned(value: unknown): boolean {
  return value === true;
}

/** Restored top-level section collapse map: unknown keys, non-boolean values,
 * or non-object payloads degrade safely to all sections expanded. */
export function sanitizeCollapsedNavSections(
  value: unknown,
): Partial<Record<NavSectionKey, true>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Partial<Record<NavSectionKey, true>> = {};
  for (const key of NAV_SECTION_KEYS) {
    if (Object.prototype.hasOwnProperty.call(value, key) && Reflect.get(value, key) === true) {
      result[key] = true;
    }
  }
  return result;
}

/** Restored collapse maps are user-editable JSON on disk: a corrupt or
 * hand-edited value must degrade to "nothing collapsed" rather than break
 * launch. */
export function sanitizeCollapsedNavGroups(
  value: unknown,
): Record<string, Record<string, true>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).flatMap(([repoPath, groups]) => {
      if (!repoPath || !groups || typeof groups !== "object" || Array.isArray(groups)) {
        return [];
      }
      const entries = Object.entries(groups as Record<string, unknown>).flatMap(
        ([groupKey, collapsed]) =>
          groupKey.length > 0 && collapsed === true ? [[groupKey, true as const] as const] : [],
      );
      return entries.length > 0 ? [[repoPath, Object.fromEntries(entries)] as const] : [];
    }),
  );
}

export interface NavigatorSlice {
  /** Branch navigator overlay raised by the "Checked out" trigger. Transient. */
  navOpen: boolean;
  /** Whether the branch navigator is docked as a persistent left sidebar. Global, persisted. */
  navPinned: boolean;
  /** Monotonic counter bumped to focus the pinned sidebar's search input without cross-component DOM queries. Transient. */
  navFocusSeq: number;
  /** Whether local branches, remote branches, and tags group into `/` prefix
   * folders ("tree") or render as flat lists ("flat"). Global, persisted. */
  navViewMode: NavViewMode;
  /** Refs pinned to the top of the branch navigator's lists: repo path →
   * `pinKey(kind, name)` (e.g. `"local|develop"`) → true. Keyed by repo like
   * `graphWidthsByRepo` — a bare ref name is not unique across repositories, so
   * a flat map would pin `main` everywhere at once. Persisted. */
  pinnedNavRefsByRepo: Record<string, Record<string, true>>;
  /** Collapsed `/` prefix groups in the branch navigator: repo path →
   * `${rowKind}|${groupPath}` (e.g. `"local|feature"`) → true. Unseen groups
   * default to expanded. Persisted. */
  collapsedNavGroupsByRepo: Record<string, Record<string, true>>;
  /** Collapsed top-level sections in the branch navigator's All view
   * (`branches`, `remotes`, `worktrees`, `tags`, `stashes`) → true. Global,
   * persisted across repositories and restarts. */
  collapsedNavSections: Partial<Record<NavSectionKey, true>>;

  openNav: () => void;
  closeNav: () => void;
  toggleNav: () => void;
  toggleNavPinned: () => void;
  setNavPinned: (pinned: boolean) => void;
  focusNavSearch: () => void;
  setNavViewMode: (mode: NavViewMode) => void;
  /** Pin/unpin a navigator ref (key = `pinKey(kind, name)`) in the open repo.
   * No-ops when no repo is open — a pin has nowhere to belong. */
  toggleNavPin: (key: string) => void;
  /** Collapse/expand a navigator prefix group (key = `${rowKind}|${groupPath}`)
   * in the open repo. No-ops when no repo is open. */
  toggleNavGroup: (groupKey: string) => void;
  /** Collapse/expand a top-level navigator section globally. */
  toggleNavSection: (section: NavSectionKey) => void;
}

/** The branch navigator. Its pinned state, view mode, pins, and collapsed
 * groups/sections persist; only the transient overlay itself closes. */
export const resetNavigator = () => ({ navOpen: false }) satisfies Pick<NavigatorSlice, "navOpen">;

export const persistedNavigator = (s: NavigatorSlice) =>
  persistedKeys(s, [
    "navPinned",
    "pinnedNavRefsByRepo",
    "navViewMode",
    "collapsedNavGroupsByRepo",
    "collapsedNavSections",
  ]);

/** The branch-navigator floating overlay owns the keyboard whenever it is up —
 * even if `navPinned` is true (e.g. raised from Pull Requests or Conflict view
 * where the docked sidebar yields). When docked in history mode, `navOpen` is
 * false so global workspace shortcuts remain active. */
export const overlayOpenNavigator = (s: NavigatorSlice) => s.navOpen;

export function createNavigatorSlice(set: SliceSet<NavigatorSlice>): NavigatorSlice {
  return {
    ...resetNavigator(),
    navPinned: false,
    navFocusSeq: 0,
    navViewMode: NavViewMode.Tree,
    pinnedNavRefsByRepo: {},
    collapsedNavGroupsByRepo: {},
    collapsedNavSections: {},

    openNav: () => set({ navOpen: true }),
    closeNav: () => set((s) => (s.navOpen ? { navOpen: false } : s)),
    toggleNav: () => set((s) => ({ navOpen: !s.navOpen })),
    toggleNavPinned: () => set((s) => ({ navPinned: !s.navPinned, navOpen: false })),
    setNavPinned: (pinned) => set({ navPinned: sanitizeNavPinned(pinned), navOpen: false }),
    focusNavSearch: () => set((s) => ({ navFocusSeq: s.navFocusSeq + 1 })),
    setNavViewMode: (mode) => set({ navViewMode: sanitizeNavViewMode(mode) }),
    toggleNavPin: (key) =>
      set((s) => {
        const repoPath = storeLinks.openRepo().summary?.path;
        if (!repoPath) return s;
        const pinned = { ...(s.pinnedNavRefsByRepo[repoPath] ?? {}) };
        if (pinned[key]) delete pinned[key];
        else pinned[key] = true;
        return { pinnedNavRefsByRepo: { ...s.pinnedNavRefsByRepo, [repoPath]: pinned } };
      }),
    toggleNavGroup: (groupKey) =>
      set((s) => {
        const repoPath = storeLinks.openRepo().summary?.path;
        if (!repoPath) return s;
        const collapsed = { ...(s.collapsedNavGroupsByRepo[repoPath] ?? {}) };
        if (collapsed[groupKey]) delete collapsed[groupKey];
        else collapsed[groupKey] = true;
        return {
          collapsedNavGroupsByRepo: { ...s.collapsedNavGroupsByRepo, [repoPath]: collapsed },
        };
      }),
    toggleNavSection: (section) =>
      set((s) => {
        const next = { ...s.collapsedNavSections };
        if (next[section]) delete next[section];
        else next[section] = true;
        return { collapsedNavSections: next };
      }),
  };
}
