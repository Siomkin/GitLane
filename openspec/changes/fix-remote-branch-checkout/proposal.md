# Proposal

## Why

Checking out a remote-tracking branch in GitLane fails with `fatal: a branch is expected, got remote branch 'origin/release'` in two concrete paths: (1) `git-svn`-style or orphaned remote-tracking refs under `refs/remotes/*` whose prefix has no `[remote "<name>"]` entry in `.git/config` yield `BranchInfo.remote = null`, so the frontend falls through to `checkoutBranch(name)` (`git switch --no-guess -- origin/release`) instead of creating/switching a local branch or detaching; and (2) the branch context menu's "Checkout `<remote>/<branch>` detached" action also calls `checkoutBranch(b)` (`detached: false`) instead of `checkoutDetached` (`detached: true`). In addition, `checkout_remote_branch` unconditionally passes `--track`, which fails on unconfigured remotes (or remotes whose fetch refspec does not map the ref), and `classify_remote_checkout` fails with a raw `merge-base` exit error when an existing local branch and the remote-tracking ref have unrelated histories.

- **Jira key:** None.
- **Processes touched:** Rust (`src-tauri/src/git/write/branch_checkout.rs`) and frontend (`src/lib/remoteBranches.ts`, `src/store/repoWriteActions/checkout.ts`, `src/components/chrome/overlays/menus/branch-context-menu/quickActions.tsx`, `src/components/chrome/overlays/menus/BranchContextMenu.tsx`, `src/components/chrome/overlays/menus/branch-context-menu/context.ts`, `src/features/graph/commit-row/refs/pills/RefPill.tsx`, and tests). No IPC command signature, `generate_handler!`, or `agent/dispatch.rs` changes are required.
- **Delta spec path:** `openspec/specs/history/write-ops/spec.md`.

## What Changes

- **Frontend remote-checkout resolution (`src/lib/remoteBranches.ts`):** Resolve a local checkout candidate for any `BranchKind.Remote` ref, preferring the backend-attributed configured `BranchInfo.remote` (preserving slash-containing configured remotes) and falling back to splitting on the first `/` — or empty remote with full ref name for single-segment refs such as `refs/remotes/git-svn` — when `BranchInfo.remote` is `null`. Keep `BranchInfo.remote` strictly configured-only so remote-delete and forge-link policies never falsely treat unconfigured refs as pushable/deletable remotes.
- **Frontend detached remote checkout (`src/store/repoWriteActions/checkout.ts`, `quickActions.tsx`, `RefPill.tsx`):** Route every detached remote checkout ("Checkout `<remote>/<branch>` detached", fallback detached checkout, and non-candidate remote pill double-click) through `checkoutDetached` with `detached: true` targeting the explicit `refs/remotes/<name>` ref and preserving the full remote display label and `"remote"` pending-pill state (never slicing the ref name to 7 characters or calling `checkoutBranch`). Offer "Checkout `<remote>/<branch>` detached" in `BranchContextMenu` alongside local checkout for remote branches so both local-branch creation/update and detached inspection are one click away.
- **Backend remote-branch checkout (`src-tauri/src/git/write/branch_checkout.rs`):**
  - Support both standard configured remotes (`refs/remotes/<remote>/<branch>`) and unconfigured/single-segment remote-tracking refs (`remote == ""` -> `refs/remotes/<branch>`).
  - When creating a missing local branch, pass `--track` only when a configured remote's fetch refspecs actually map the remote-tracking ref; otherwise fall back to `--no-track` (`git switch --no-track -c <branch> -- <remote_ref>`).
  - Preserve all existing safeguards for an existing local branch (fast-forward when behind, switch unchanged when equal/ahead, align equivalent sibling, refuse divergence without mutating HEAD or the local ref, refuse active operations and other-worktree claims), and handle unrelated histories (no merge base) cleanly in `classify_remote_checkout` instead of failing with a raw `merge-base` error.
  - Ensure the full remote-checkout and detached-checkout flows work cleanly on repositories with an unborn `HEAD` (both when the checked-out branch name differs from and when it matches the unborn `HEAD` branch name).
- **Tests:** Add Rust integration tests in `src-tauri/src/git/write/tests/branch_checkout/` and frontend Vitest tests covering standard configured remotes, `git-svn`-style unconfigured `refs/remotes/origin/*` and single-segment `refs/remotes/git-svn` refs, narrow fetch refspecs, existing local branch conflicts (matching, behind, ahead, diverged, unrelated histories), detached remote checkout, and unborn `HEAD` repositories.

## Capabilities

### New Capabilities
<!-- None — this extends the existing write-ops capability. -->

### Modified Capabilities
- `history/write-ops`: Extend remote-branch checkout requirements to cover unconfigured/non-trackable remote-tracking refs (such as `git-svn`), explicit detached checkout of remote-tracking refs, unrelated-history local branch conflicts, and repositories with an unborn `HEAD`.

## Non-goals

- Changing `BranchInfo.remote` to populate unconfigured remotes (which would falsely enable remote deletion, push targets, or forge links for `git-svn` or orphaned remote refs).
- Adding `git-svn` sync/fetch/dcommit commands or SVN-specific UI workflows.
- Adding a new interactive modal/prompt for renaming conflicting local branches on checkout (the existing "Create branch here…" menu item already covers creating a differently-named local branch, and refusing diverged local branches plus offering one-click detached checkout avoids data loss without extra modal friction).
- Changing `checkout` or `checkout_remote_branch` IPC signatures, `src-tauri/src/lib.rs`, or `src-tauri/src/agent/dispatch.rs`.

## Impact

- **Backend:** `src-tauri/src/git/write/branch_checkout.rs` (copying the existing `git::read::open` / `git2` read-only config inspection pattern used in `git/read/branches.rs` and `git/write/head.rs`, while keeping all writes on `run_switch` / `run_git` per the read/write split).
- **Frontend:** `src/lib/remoteBranches.ts` (mirroring the fallback-to-first-`/` convention in `src/lib/remoteAccounts.ts::remoteNameForUpstream` and `src/lib/tagRemoteStatus.ts::splitRemoteRefName`), `src/store/repoWriteActions/checkout.ts`, `src/components/chrome/overlays/menus/BranchContextMenu.tsx`, `src/components/chrome/overlays/menus/branch-context-menu/context.ts`, `src/components/chrome/overlays/menus/branch-context-menu/quickActions.tsx`, and `src/features/graph/commit-row/refs/pills/RefPill.tsx`.
- **Secrets / auth / IPC risk:** None. Branch checkout is strictly local (no network transport, no credentials, no provider tokens, no new secret-bearing IPC parameters, and no changes to the IPC command surface). Existing `redact_secrets` handling on checkout hook/warning output remains intact.
