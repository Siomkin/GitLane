import { useMemo } from "react";
import type { RepoSummary, WorktreeInfo } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { isActiveWorktreePath, worktreeName } from "@/lib/worktrees";

/** A detached worktree parked on a commit, for the row's worktree pill. */
export interface DetachedWorktreeAt {
  /** Distinguishing directory label (see {@link worktreeName}). */
  name: string;
  path: string;
  headOid: string;
  isMain: boolean;
  /** The worktree holds uncommitted work — the pill trails an amber dot.
   * Best-effort: false until the probe lands (see `repo/worktreeDirty.ts`). */
  dirty: boolean;
}

/** Stable frozen empty list so memoized commit rows keep referential identity. */
export const EMPTY_DETACHED_WORKTREES: readonly DetachedWorktreeAt[] = Object.freeze([]);

/** Index detached non-active worktrees by their HEAD commit OID once per
 * worktree-list change instead of scanning all worktrees per mounted row. */
export function buildDetachedWorktreesByOid(
  worktrees: WorktreeInfo[],
  summary: RepoSummary | null,
  dirtyWorktrees: readonly string[],
): ReadonlyMap<string, DetachedWorktreeAt[]> {
  const byOid = new Map<string, DetachedWorktreeAt[]>();
  if (worktrees.length === 0) return byOid;
  const dirtySet = dirtyWorktrees.length > 0 ? new Set(dirtyWorktrees) : null;
  for (const wt of worktrees) {
    if (wt.branch || wt.bare || wt.prunable || !wt.head || isActiveWorktreePath(summary, wt.path)) {
      continue;
    }
    const entry: DetachedWorktreeAt = {
      name: worktreeName(wt, worktrees),
      path: wt.path,
      headOid: wt.head,
      isMain: wt.isMain,
      dirty: dirtySet ? dirtySet.has(wt.path) : false,
    };
    const existing = byOid.get(wt.head);
    if (existing) existing.push(entry);
    else byOid.set(wt.head, [entry]);
  }
  return byOid;
}

/** Detached worktrees (checked out to a commit, no branch) whose HEAD sits on
 * this commit. A branch checked out elsewhere already surfaces via its branch
 * pill's worktree glyph, but a detached worktree has no ref at all — without
 * this it is invisible in the graph. The *open* worktree is excluded (matching
 * the branch glyphs' other-worktree-only rule): its detached HEAD is labelled
 * by the accent DetachedHeadPill (plus the graph's HEAD marker), so a place-
 * pill here would duplicate it.
 * The selector returns a JSON primitive so a row only re-renders when its own
 * worktree set actually changes. */
export function useDetachedWorktreesAt(commitId: string): readonly DetachedWorktreeAt[] {
  const json = useRepo((s) => {
    const entries = buildDetachedWorktreesByOid(s.worktrees, s.summary, s.dirtyWorktrees).get(
      commitId,
    );
    return entries ? JSON.stringify(entries) : "";
  });
  return useMemo(
    () => (json === "" ? EMPTY_DETACHED_WORKTREES : (JSON.parse(json) as DetachedWorktreeAt[])),
    [json],
  );
}
