export type LeftTab = "history" | "changes" | "pulls";

/** Right inspector panel tabs: contextual details vs the repository Files browser. */
export type RightTab = "details" | "files";

/** How a file diff renders: one unified +/- column, or old/new side by side. A
 * user preference the review workspace reads from the ui store, so it lives
 * here (not in a feature) where the store can own it without importing from
 * features. */
export type DiffMode = "unified" | "split";

/** Whitespace-filtering mode for local single-file diffs. Mirrors Rust
 * `DiffWhitespace` (`none`, `eol`, `change`, `all`) and is persisted globally
 * in the ui store alongside `diffMode`. */
export const DiffWhitespace = {
  None: "none",
  Eol: "eol",
  Change: "change",
  All: "all",
} as const;
export type DiffWhitespace = (typeof DiffWhitespace)[keyof typeof DiffWhitespace];

/** How a changed-files list is laid out: a flat repo-relative **Path** list, or
 * a collapsible directory **Tree**. A view preference shared across the changed-
 * files inspectors and the stacked "review all" ordering, so it lives here (not
 * in a feature) where the ui store can own it without importing from features.
 *
 * Single source of truth for the two values — reference `FileListView.Path` /
 * `FileListView.Tree` rather than bare `"path"` / `"tree"` literals so a typo
 * fails to compile and a rename is one edit. */
export const FileListView = {
  Path: "path",
  Tree: "tree",
} as const;
export type FileListView = (typeof FileListView)[keyof typeof FileListView];

/** The two views of the Changes tab: Include (HEAD vs working tree, per-file and
 * per-difference include checkboxes) or Staging area (staged and unstaged apart).
 * Both read and write the git index; only the presentation differs. */
export const ChangesView = {
  Include: "include",
  Staging: "staging",
} as const;
export type ChangesView = (typeof ChangesView)[keyof typeof ChangesView];

/** Which inspector a multi-commit selection shows (issue #692): the picked
 * commits' net merged diff (`Merged`, default) or the accumulated range between
 * the endpoints (`Range`). Persisted in the ui store so a user's preference
 * survives selections and restarts. */
export const SelectionViewMode = {
  Merged: "merged",
  Range: "range",
} as const;
export type SelectionViewMode = (typeof SelectionViewMode)[keyof typeof SelectionViewMode];

/** Shared monospace stack for diffs and the terminal. Lists a preferred face per
 *  platform so each OS renders its native programming font before the generic
 *  fallback: SF Mono/Menlo (macOS), Cascadia Code/Segoe UI Mono/Consolas
 *  (Windows), DejaVu/Liberation (Linux). */
export const MONO_FONT =
  "ui-monospace, 'SF Mono', 'Cascadia Code', 'Segoe UI Mono', Menlo, Consolas, 'DejaVu Sans Mono', 'Liberation Mono', monospace";

/** Pixel size for the integrated terminal — same as commit-row / chrome body
 *  text (`text-[13px]`). xterm.js injects a `<style>` element for font-size;
 *  our CSP (`style-src 'self'`, no `'unsafe-inline'`) blocks that, so cells
 *  would inherit the 16px browser default. The option still drives character
 *  metrics (applied as a style *attribute*, which `style-src-attr` allows),
 *  and the pane host repeats it as an attribute so the glyphs inherit 13px. */
export const TERMINAL_FONT_SIZE = 13;

/** Keyboard-only focus ring (focus-visible, so mouse clicks show nothing).
 * Inset so it stays visible inside overflow-hidden rows and menus. */
export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--accent)]";

/** Imperative hover feedback for a commit-row drop target (`data-branch-drop-active="true"`),
 * driven by `hooks/branchDragFeedback` with zero React re-renders. Uses `::after` for the
 * dashed inset frame so row text never shifts. */
export const COMMIT_DROP_ACTIVE =
  "data-[branch-drop-active=true]:opacity-100! data-[branch-drop-active=true]:[--row-tint:color-mix(in_srgb,var(--accent)_8%,transparent)]! dark:data-[branch-drop-active=true]:[--row-tint:color-mix(in_srgb,var(--accent)_10%,transparent)]! data-[branch-drop-active=true]:after:pointer-events-none data-[branch-drop-active=true]:after:absolute data-[branch-drop-active=true]:after:inset-x-1.5 data-[branch-drop-active=true]:after:inset-y-0.5 data-[branch-drop-active=true]:after:z-20 data-[branch-drop-active=true]:after:rounded-md data-[branch-drop-active=true]:after:border-[1.5px] data-[branch-drop-active=true]:after:border-dashed data-[branch-drop-active=true]:after:border-[var(--accent)] data-[branch-drop-active=true]:after:content-['']";

/** Imperative drag-source dimming (`data-branch-drag-source="true"`) and active hover
 * highlight (`data-branch-drop-active="true"`) for branch ref pills and navigator rows.
 * Uses a gradient overlay so current-branch pills keep white-on-accent contrast and an
 * inset shadow so elements without a default border never shift. */
export const BRANCH_REF_DRAG_FEEDBACK =
  "data-[branch-drag-source=true]:opacity-45 data-[branch-drag-source=true]:outline-[1.5px] data-[branch-drag-source=true]:outline-dashed data-[branch-drag-source=true]:-outline-offset-[1.5px] data-[branch-drag-source=true]:outline-[var(--accent)] data-[branch-drop-active=true]:border-[var(--accent)]! data-[branch-drop-active=true]:[background-image:linear-gradient(var(--accent-soft),var(--accent-soft))] data-[branch-drop-active=true]:shadow-[inset_0_0_0_1.5px_var(--accent),0_0_0_2.5px_color-mix(in_srgb,var(--accent)_22%,transparent)]! dark:data-[branch-drop-active=true]:shadow-[inset_0_0_0_1.5px_var(--accent),0_0_0_2.5px_color-mix(in_srgb,var(--accent)_26%,transparent)]!";

export const control =
  "min-h-8 cursor-pointer rounded-lg border border-black/10 px-3 text-[13px] font-medium text-neutral-700 transition hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5";

export const eyebrow =
  "text-[11px] font-semibold uppercase tracking-wider text-neutral-400";

/** Gap between the floating terminal and the window/workspace edges. Matches the
 * workspace shell's `px-2.5 pb-2.5` (10px) so the terminal's edges line up with
 * the workspace blocks. Lives here (not in the terminal feature) because the ui
 * store's inset clamp needs the same floor without importing from features. */
export const TERMINAL_EDGE_MARGIN = 10;

/** Floating-terminal height clamps — shared by the ui store's setters and the
 * terminal feature's drag geometry so they can't drift apart. */
export const TERMINAL_MIN_HEIGHT = 160;
export const TERMINAL_MAX_HEIGHT = 860;

const INITIAL_CHARACTER = /[\p{L}\p{N}]/u;

/** The one avatar-initials rule, so a person reads the same on every surface
 * (graph node, inspector, blame, PR lists, identity chips): the first letter
 * or digit of the first and last word, splitting on whitespace and `._-`
 * ("Jean Paul Sartre" → "JS", "john.doe" → "JD", "Linus" → "L"), uppercased.
 * `fallback` when the name has no letter or digit at all. */
export function initials(name: string, fallback = "?"): string {
  const characters = name
    .trim()
    .split(/[\s._-]+/u)
    .map((part) => [...part].find((character) => INITIAL_CHARACTER.test(character)))
    .filter((character): character is string => character !== undefined);
  if (characters.length === 0) return fallback;
  const picked =
    characters.length === 1 ? characters[0] : `${characters[0]}${characters[characters.length - 1]}`;
  return picked.toLocaleUpperCase();
}

/** A pickable suggestion in a prompt's combobox list. Selecting a row submits
 * with its `value`; the typed text still acts as a free-text fallback so refs
 * outside the list (a raw SHA, `HEAD~1`) stay reachable. */
export interface PromptOption {
  value: string;
  /** Display text (defaults to `value`). */
  label?: string;
  /** Muted right-aligned hint shown on the row (e.g. "current", "remote"). */
  hint?: string;
}
