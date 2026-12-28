import { useEffect, useMemo } from "react";
import { useKeyedState } from "@/hooks/useKeyedState";
import type { FileChange } from "@/lib/api";
import { basename } from "@/lib/paths";
import { overlayOpen, useUi } from "@/store/ui";
import { movedFrom } from "./types";

/** Files whose **name**, or the name they were renamed from, contains `query`
 * (case-insensitive). Deliberately not the full path: a query matching a
 * directory would otherwise pull in every file under it, which reads as "the
 * filter is broken" when the listed names don't contain the query. An
 * empty/blank query keeps the list intact. Generic so callers can filter
 * `IncludeRow[]` directly without dropping `source` or `checked` state. */
export function filterFilesByName<T extends FileChange | { path: string; file: FileChange }>(
  files: T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return files;
  return files.filter((f) => {
    const oldPath = movedFrom("file" in f ? f.file : f);
    return [f.path, oldPath].some((path) => path && basename(path).toLowerCase().includes(needle));
  });
}

/** Reveal-on-demand filter for a changed-files list (design 3b): hidden until
 * the magnifier button opens it (⌘F is deliberately left to the history
 * search), matched as a case-insensitive substring of the file name — see
 * {@link filterFilesByName}. Closing (Esc / the ✕) clears the query.
 *
 * `resetKey` scopes the filter to one subject: when it changes (a different
 * commit is selected), the field closes and the query clears so a stale query
 * never silently filters the next commit's files. */
export function useFileFilter(files: FileChange[], resetKey?: string | null) {
  const [open, setOpen] = useKeyedState(resetKey, false);
  const [query, setQuery] = useKeyedState(resetKey, "");

  // Esc closes wherever focus sits — the input's own handler only covers the
  // focused case, and after clicking a row focus has moved into the list.
  // Capture phase so no other handler can swallow the key first — which also
  // runs it ahead of every overlay's own Escape, so it stands down while one is
  // open (a context menu's Esc must not also clear the query), as the history
  // search bar does.
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      if (overlayOpen(useUi.getState())) return;
      // Base UI popovers (e.g. WorkingDisplayPopover) manage open state outside
      // `useUi` and dismiss on Escape — let the first Escape close the popover
      // without also clearing the active filter.
      if (document.querySelector('[data-slot="popover-content"][data-open]') !== null) return;
      // Claim Escape so closing the filter does not also bubble to
      // useWorkspaceEscape and back out of the open diff/review workspace.
      e.stopPropagation();
      setOpen(false);
      setQuery("");
    };
    document.addEventListener("keydown", onEsc, true);
    return () => document.removeEventListener("keydown", onEsc, true);
  }, [open, setOpen, setQuery]);

  const matchQuery = query.trim().toLowerCase();
  const filtered = useMemo(
    () => filterFilesByName(files, matchQuery),
    [files, matchQuery],
  );

  return {
    open,
    openFilter: () => setOpen(true),
    close: () => {
      setOpen(false);
      setQuery("");
    },
    query,
    setQuery,
    matchQuery,
    filtered,
  };
}
