// Drag-a-folder-onto-the-window decisions (issue #717): the pure policy that
// turns backend path probes into per-path actions. The executor lives in
// `hooks/useOsFolderDrop` — this module stays free of store/IPC imports so the
// whole decision table is unit-testable in isolation.

import type { DroppedPathProbe } from "@/lib/api";

/** What to do with one dropped path. `open` and `focus` both hand the
 * canonical repository root to `loadRepo` (which appends a new tab or focuses
 * the already-open one); they are distinct decisions so tests and logs can
 * tell "new tab" from "existing tab" apart. */
export type FolderDropDecision =
  | { action: "focus"; path: string }
  | { action: "open"; path: string }
  | { action: "init-confirm"; path: string }
  | { action: "ignore-file"; path: string }
  | { action: "ignore-missing"; path: string };

/** Decide each dropped path (drop order preserved):
 *
 * - a repository (the folder itself or an ancestor of it) opens — a dropped
 *   subdirectory re-roots to the canonical repo root, and a root that is
 *   already open focuses its tab instead of adding a second one;
 * - a plain folder is the confirm-to-init candidate (nothing happens unless
 *   the user explicitly confirms `git init` in place);
 * - a regular file is ignored (a light toast, never an error dialog);
 * - a path that vanished between the drop and the probe is silently skipped.
 */
export function decideFolderDrops(
  probes: DroppedPathProbe[],
  openPaths: string[],
): FolderDropDecision[] {
  return probes.map((probe) => {
    switch (probe.kind) {
      case "repository": {
        // `repoRoot` is the backend's canonical root — the exact path a folder
        // pick keys tabs by, so the already-open check below can never miss.
        const path = probe.repoRoot ?? probe.path;
        return openPaths.includes(path)
          ? { action: "focus", path }
          : { action: "open", path };
      }
      case "folder":
        return { action: "init-confirm", path: probe.path };
      case "file":
        return { action: "ignore-file", path: probe.path };
      case "missing":
        return { action: "ignore-missing", path: probe.path };
    }
  });
}

/** How many dropped paths were regular files — the count the light
 * "files skipped" toast reports (0 → no toast). */
export function ignoredFileCount(decisions: FolderDropDecision[]): number {
  return decisions.filter((d) => d.action === "ignore-file").length;
}
