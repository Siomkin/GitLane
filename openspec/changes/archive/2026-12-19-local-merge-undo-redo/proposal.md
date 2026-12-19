# Proposal

**Tracking:** GitHub issue #779 (no Jira `GL-xx` key assigned).
**Processes touched:** Rust backend (`src-tauri/`), Tauri IPC + `gitlane-agent` remote dispatch, and React/TypeScript frontend (`src/`).
**Spec paths:**
- New: `openspec/specs/history/merge-undo-redo/spec.md`
- Modified: `openspec/specs/chrome/keyboard-shortcuts/spec.md`

## Why

After performing a local merge in GitLane (e.g., dragging the wrong source branch, picking the wrong target branch, or previewing a merge result before deciding), there is no one-step way to undo it or redo it afterward. Successful merges are silent, `ReflogRecoveryDialog` only offers Create branch / Checkout rather than resetting the current branch, and manually resetting via the commit graph requires locating the pre-merge commit, running a hard reset, and later re-dragging the branch to merge again.

Git already records every local merge's pre-merge OID, post-merge OID, and source description in the branch reflog (`refs/heads/<branch>`). Exposing a browser-style **Back / Forward** (undo / redo) control backed directly by the branch reflog gives users safe, persistent, one-click merge reversibility — including for merges performed via `git merge` in a terminal — without app-managed undo state.

## What Changes

- **Reflog-backed local merge history reader (Rust `libgit2` + IPC):**
  - Add a bounded `list_merge_history` read command (`src-tauri/src/git/read/merge_history.rs`, wired through `commands/branches.rs`, `lib.rs`, `agent/dispatch.rs`, and `src/lib/api/git/branches.ts`) that reads `refs/heads/<current-branch>` via `libgit2`, recognizes local merge commits (`merge …: Merge made by …`, `commit (merge): …`) and local fast-forwards (`merge …: Fast-forward`), excludes `pull` fast-forwards, checks object availability in the ODB, and computes the current Back and Forward cursor positions from `HEAD`.
  - Update non-checked-out fast-forwards in `src-tauri/src/git/write/history/fast_forward.rs` to pass `-m "merge <target_oid>: Fast-forward"` to `git update-ref` so in-place fast-forwards leave recognizable merge reflog entries matching checked-out fast-forwards.
- **Guarded clean-step write command (Rust `git` CLI + `hard_reset_lease`):**
  - Add `step_merge_history` (`src-tauri/src/git/write/history/merge_step.rs`) to perform a single clean, adjacent Back or Forward step directly without a confirmation dialog, while still validating `expected_branch`, `expected_head_oid`, `target_oid` object existence, zero tracked changes, and zero untracked obstructions under `lock_index_writes`, and executing `git reset --hard` through `hard_reset_lease::capture` + `validate_at_mutation_boundary` (`ValidatedScope` + `--no-replace-objects`).
  - Whenever the working tree has uncommitted tracked changes, untracked obstructions, commits exist after the merge, or the user jumps across steps from the history dropdown, fail closed (or route upfront) into the existing `preview_reset(..., "hard", branch)` confirmation dialog and `resetBranchTo` pipeline.
- **Unified Recover popover, shortcuts, and action toasts (React/TypeScript):**
  - Keep **zero new toolbar buttons**: upgrade the existing **Recover** `ToolbarAction` in `ActionBar.tsx` (following the `provider-indicator/` folder-module precedent) to show a subtle accent indicator dot when a Back or Forward merge step is ready.
  - Clicking **Recover** opens a lightweight popover with one-click **Back** (`⌘Z`) and **Forward** (`⌘⇧Z`) buttons at the top (each carrying dynamic enabled/disabled tooltips explaining the target merge or why stepping is unavailable), the current branch's recent **Local merge history** steps below (timestamp, source → branch, merge kind & short OID, active/undone/unavailable status, click-to-jump to a step's `before` or `after`), and an **"Open full Reflog recovery…"** footer action that opens the existing `ReflogRecoveryDialog`.
  - Register customizable global shortcuts **Undo merge** (`mod+Z`) and **Redo merge** (`mod+shift+Z`) in `src/lib/shortcuts/registry.ts` and `useShortcuts.ts`, honoring existing text-entry, overlay, and terminal precedence so `⌘Z` inside inputs remains text undo.
  - Show a post-step toast with a quick inverse action button (**Forward** after stepping Back, **Back** after stepping Forward) using `useNotifications` (`NotifyAction`).
  - Add localization keys across all 6 shipped locales (`de`, `en`, `es`, `fr`, `ru`, `zh-CN`).

## Capabilities

### New Capabilities

- `history/merge-undo-redo`: Reflog-derived local merge history on the current branch, one-click Back / Forward stepping with automatic reset-confirmation fallback on dirty trees or newer commits, a local merge history dropdown for jumping to steps, post-step undo/redo toasts, and consistent fast-forward reflog recording.

### Modified Capabilities

- `chrome/keyboard-shortcuts`: Extend the customizable single-chord global command shortcut list with **Undo merge** (`mod+Z`) and **Redo merge** (`mod+shift+Z`), preserving text-input, overlay, and terminal precedence.

## Non-goals

- General repo-wide undo/redo for `rebase`, `reset`, `cherry-pick`, `commit`, or `stash` (the reflog + HEAD-cursor architecture leaves room to generalize later, but this change is scoped strictly to local merges).
- Including `pull` fast-forwards (`pull <ref>: Fast-forward`) in merge history.
- Switching back to a previously checked-out branch after stepping Back from a cross-branch `merge_into` (GitLane stays on the current branch so behavior is pure reflog state across restarts and terminal merges).
- Re-running `git merge` by branch name if a merge commit has been garbage-collected (GC'd commits are reported as unavailable for Forward rather than silently re-merging a potentially moved ref).
- Replacing or altering `ReflogRecoveryDialog`, in-progress conflict **Abort** / **Continue**, or the existing `reset_to` / `preview_reset` flows.

## Secrets, Auth & IPC Risk

- **No secrets or credentials:** Neither `list_merge_history` nor `step_merge_history` accepts, reads, logs, persists, or returns any token, password, or credential. Both are headless repository commands classified as remote-capable in `src-tauri/src/agent/dispatch.rs`, so they work identically on local and `ssh://` remote repositories.
- **Destructive reset safety:** Stepping Back/Forward performs a hard reset of the current branch. The backend never trusts frontend cleanliness or HEAD snapshots: `step_merge_history` checks live branch/HEAD compare-and-swap, tracked changes, and untracked obstructions under `lock_index_writes` and mutates exclusively via `hard_reset_lease`'s `ValidatedScope` (`--no-replace-objects`), failing closed to `needsConfirmation` or `WriteError::stale` if anything moved or became dirty.

## Precedents to Copy

- **Reflog reading via libgit2:** `src-tauri/src/git/graph/stashes.rs` (`repo.reflog(...)`) and `src-tauri/src/git/read/` bounded read modules (e.g., `read/search.rs`, `read/range.rs`).
- **Leased hard reset & confirmation preview:** `src-tauri/src/git/write/reset.rs`, `src-tauri/src/git/write/hard_reset_lease/`, `src-tauri/src/git/write/recovery/reset.rs`, and `src/components/chrome/overlays/menus/previewConfirm.ts`.
- **Store secondary refresh + write actions:** `src/store/repoLifecycle/sideEffects.ts`, `src/store/repoRefreshActions.ts`, `src/store/repoRefresh/publish.ts`, and `src/store/repoWriteActions/history.ts`.
- **Toolbar cluster with popover dropdown:** `src/components/chrome/action-bar/provider-indicator/` (`ProviderIndicator.tsx`, `ProviderPopover.tsx`, `model.ts`) + `useDismiss`.
- **Action toasts & shortcuts:** `src/store/notifications.ts` (`NotifyAction`), `src/lib/shortcuts/registry.ts`, `src/components/chrome/useShortcuts.ts`.

## Impact

- **Rust backend:** New read module `src-tauri/src/git/read/merge_history.rs`, new write module `src-tauri/src/git/write/history/merge_step.rs`, new types in `src-tauri/src/git/types/`, small `-m` update in `src-tauri/src/git/write/history/fast_forward.rs`, command declarations in `src-tauri/src/commands/branches.rs`, registration in `src-tauri/src/lib.rs` and `src-tauri/src/agent/dispatch.rs`, bound table update in `docs/rules/architecture-rules-rust.md` §1a.
- **Frontend:** New API types/schemas/wrappers (`src/lib/api/git/branches.ts`, `src/lib/api/git/types/`, `src/lib/api/schemas/`), repo store state + refresh + write actions (`repoTypes/`, `repoLifecycle/`, `repoRefreshActions.ts`, `repoWriteActions/history.ts`), new toolbar folder module `src/components/chrome/action-bar/merge-history/`, shortcut registration in `src/lib/shortcuts/registry.ts` + `useShortcuts.ts`, and translations in all 6 locales (`src/lib/i18n/`).
- **Dependencies / Tauri plugins:** None added.
