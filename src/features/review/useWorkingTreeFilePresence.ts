// Disposable path-specific working-tree presence probe for the ReviewHeader
// Edit button. Calls `repo_file_text` with the same 8,000-byte binary-sniff
// cap as the full file reader so it checks the exact path on disk — including
// gitignored files, binary replacements, and repos whose listing is truncated.
// Results are scoped to `(repoPath, path, changes)` so any worktree refresh
// immediately invalidates the prior result until the new probe finishes, and
// `verifyNow()` re-checks before opening the editor so removals the watcher
// missed (e.g. gitignored files) never navigate into a read-error screen.

import { useCallback, useEffect, useRef, useState } from "react";
// eslint-disable-next-line no-restricted-imports -- local per-file existence probe for the selected file, disposable read (architecture-rules-react.md §1)
import { api, toCommandError, type WorkingChanges } from "@/lib/api";

/** Matches `BINARY_SNIFF_BYTES` in `src-tauri/src/git/status/files.rs`. */
export const BINARY_SNIFF_BYTES = 8000;

export type WorkingTreePresence = "checking" | "present" | "binary" | "missing" | "error";

type SettledPresence = Exclude<WorkingTreePresence, "checking">;

type ProbeState = {
  repoPath: string;
  path: string;
  changes: WorkingChanges;
  status: WorkingTreePresence;
};

async function probePath(repoPath: string, path: string): Promise<SettledPresence> {
  try {
    const content = await api.repoFileText(repoPath, path, BINARY_SNIFF_BYTES);
    return content.binary ? "binary" : "present";
  } catch (e: unknown) {
    return toCommandError(e).code === "fileMissing" ? "missing" : "error";
  }
}

export function useWorkingTreeFilePresence(
  repoPath: string | null,
  path: string | null,
  changes: WorkingChanges,
  enabled: boolean,
): {
  status: WorkingTreePresence;
  verifyNow: () => Promise<SettledPresence | null>;
} {
  const [state, setState] = useState<ProbeState | null>(null);
  const genRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !repoPath || !path) return;
    let live = true;
    const gen = ++genRef.current;
    void probePath(repoPath, path).then((status) => {
      if (live && mountedRef.current && genRef.current === gen) {
        setState({ repoPath, path, changes, status });
      }
    });
    return () => {
      live = false;
    };
  }, [enabled, repoPath, path, changes]);

  const verifyNow = useCallback(async (): Promise<SettledPresence | null> => {
    if (!repoPath || !path) return "missing";
    const gen = ++genRef.current;
    setState({ repoPath, path, changes, status: "checking" });
    const status = await probePath(repoPath, path);
    if (!mountedRef.current || genRef.current !== gen) return null;
    setState({ repoPath, path, changes, status });
    return status;
  }, [repoPath, path, changes]);

  if (!enabled || !repoPath || !path) {
    return { status: "checking", verifyNow };
  }
  const matches =
    state !== null &&
    state.repoPath === repoPath &&
    state.path === path &&
    state.changes === changes;
  return { status: matches ? state.status : "checking", verifyNow };
}
