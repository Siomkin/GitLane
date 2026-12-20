# Proposal

**Jira:** None

**Processes touched:** Rust backend (`src-tauri/`), IPC (Tauri commands + remote SSH agent dispatch + TS API), React/TypeScript frontend (`src/`).

## Why

Rebasing another worktree onto a newer base (such as `latest` or `main`) currently forces the user to open that worktree first and then run a rebase from inside it. Detached worktrees (`WorktreePill`, `WorktreeRow`, `DetachedHeadPill`) are not draggable at all, and branch-backed worktrees have **Rebase** disabled in the drag-and-drop `ActionMenu` whenever the branch is checked out in another worktree — even though GitLane already delegates fast-forwards to the owning worktree.

Allowing users to drag any worktree (detached or branch-backed) onto a branch, remote ref, or commit and rebase (or fast-forward) it in place removes the tab-switching friction without disturbing the currently open working tree.

## What Changes

- **Draggable worktrees:**
  - Make detached worktree graph pills (`WorktreePill`), the active detached HEAD pill (`DetachedHeadPill`), and non-bare/non-prunable navigator `WorktreeRow` items draggable onto local branches, remote-tracking refs, and commits.
  - Dragging a branch-backed `WorktreeRow` behaves identically to dragging its local `RefPill`.
- **Unlock rebase for branches held in another worktree:**
  - In `ActionMenu`, enable **Rebase** when the branch to rebase is checked out in another non-bare, non-prunable worktree (matching how **Fast-forward** already works).
  - In `git::write::history::rebase`, detect when `source` is checked out in another registered worktree, verify its live `HEAD` and absence of an active rebase/bisect claim, and run `git rebase <onto_oid>` inside that worktree without touching the open tab's working tree.
- **Detached worktree rebase and fast-forward:**
  - Add backend + IPC commands (`rebase_worktree`, `fast_forward_worktree`, remote-capable via `agent/dispatch.rs`) that validate a registered non-bare, non-prunable detached worktree and its expected `HEAD` OID, then run `git rebase <onto_oid>` or `git merge --ff-only <target_oid>` inside that worktree under the shared `commondir` index lock.
  - When dropping a detached worktree onto a target, `ActionMenu` offers **Fast-forward** (when the target is a descendant of the worktree's `HEAD`) and **Rebase onto `<target>`**.
- **Confirmation & cross-worktree conflict handling:**
  - Rebase confirmation names the owning worktree when rebasing in another worktree and omits the "checkout first" prerequisite.
  - If a rebase in *another* worktree pauses on conflicts, keep the current tab open, refresh the graph, and present a modal dialog naming the conflicted worktree with **Open worktree**, **Open in new tab**, and **Stay here** actions. (Rebasing the *active* detached worktree continues to route directly into `ConflictWorkspace`.)

## Capabilities

### New Capabilities

_(None — extends existing history write operations.)_

### Modified Capabilities

- `history/write-ops`: Support drag-and-drop rebase (and fast-forward for detached worktrees) of both detached and branch-backed worktrees in their owning worktree without switching the active tab, plus a conflict prompt offering to open the paused worktree when conflicts occur outside the active tab.

## Non-goals

- Adding Reset or Merge actions to detached worktree drops (kept focused on Fast-forward and Rebase).
- Unlocking Reset or Merge for branches held in another worktree (remains disabled in `ActionMenu`).
- Auto-stashing dirty changes (`--autostash`) before rebasing another worktree; Git's standard dirty-worktree refusal stays intact.
- Changing how `ConflictWorkspace` resolves conflicts once a worktree is open.

## Secrets, Auth & IPC Risk

- **No secrets or credentials:** Neither the updated `rebase_onto` nor the new worktree commands accept, store, log, or return user secrets or provider tokens; they run local Git history commands (`rebase`, `merge --ff-only`) only.
- **Path & state safety:** `rebase_worktree` and `fast_forward_worktree` MUST resolve `worktree_path` against `git worktree list --porcelain` (`same_path`) so callers cannot target arbitrary filesystem directories outside the repository's registered worktrees, and MUST enforce `expected_head_oid` + `commondir` index locking before mutating.

## Existing Patterns to Copy

- Owning-worktree delegation & claim checks: `src-tauri/src/git/write/history/fast_forward.rs`
- Registered detached-worktree validation & `HEAD` verification: `src-tauri/src/git/write/worktrees/lifecycle.rs` (`create_branch_in_worktree`)
- Pointer-driven drag wiring: `src/hooks/useBranchRefDrag.ts`, `src/hooks/branchPointerDrag.ts`, `src/lib/branchDragTargets.ts`
- Drop action menu & rebase confirm: `src/components/chrome/overlays/menus/ActionMenu.tsx`, `src/components/chrome/overlays/menus/rebaseConfirm.ts`

## Impact

- **Backend:** `src-tauri/src/git/write/history/rebase.rs`, `src-tauri/src/git/write/history/fast_forward.rs` (or sibling worktree helper), `src-tauri/src/commands/worktrees.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/agent/dispatch.rs`.
- **Frontend:** `src/lib/graphActions.ts`, `src/lib/branchDragTargets.ts`, `src/hooks/branchPointerDrag.ts`, `src/lib/api/git/worktrees.ts`, `src/store/repoWriteActions/history.ts`, `src/store/ui/`, `WorktreePill.tsx`, `DetachedHeadPill.tsx`, `WorktreeRow.tsx`, `ActionMenu.tsx`, `rebaseConfirm.ts`, plus i18n strings and tests.
