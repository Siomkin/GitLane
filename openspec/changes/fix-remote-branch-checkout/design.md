# Design

## Context

See `proposal.md` for the problem statement and motivation. In GitLane's current architecture:

- **Engine split:** Repository reads (`src-tauri/src/git/read/branches.rs`) use `libgit2` (`git2`, `default-features = false`); all repository mutations (`src-tauri/src/git/write/branch_checkout.rs`) shell out to the user's `git` CLI through `run_switch` / `run_git` (`src-tauri/src/git/write/head.rs`, `cli.rs`). No `forge::context()` provider code is involved.
- **IPC boundary:** `checkout(path, target, detached)` and `checkout_remote_branch(path, remote, branch)` already exist across all four layers (`git/write/branch_checkout.rs`, `commands/branches.rs` + `lib.rs`, `git/types/`, `src/lib/api/git/branches.ts`) and in `src-tauri/src/agent/dispatch.rs`. This change keeps both IPC signatures unchanged so local and SSH-remote (`gitlane-agent`) invocations stay wire-compatible.
- **Zustand store:** `useRepo` (`src/store/repoWriteActions/checkout.ts`) owns `checkoutBranch`, `checkoutRemoteBranch`, and `checkoutDetached`. No new store or folder-module split is required.
- **Graph layout:** `src-tauri/src/git/graph/refs.rs` already seeds commits from all `refs/remotes/*` refs even when `HEAD` is unborn; no layout work is needed in Rust or JS.
- **Dependencies / plugins:** None. Checked against `docs/tauri-plugin-decisions.md`; no Tauri plugins, capabilities, CSP entries, or JS/Rust crates are added.

## Goals / Non-Goals

**Goals:**
- Make local-branch checkout work for all `refs/remotes/*` refs: standard configured remotes, unconfigured `git-svn`-style `refs/remotes/origin/*` refs, single-segment `refs/remotes/git-svn` refs, and configured remotes with narrow fetch refspecs.
- Make detached checkout of any remote-tracking ref actually pass `detached: true` (`git switch --detach -- refs/remotes/<name>`) with accurate pending-pill matching and full-name feedback labels.
- Classify unrelated-history local/remote conflicts cleanly as diverged (or equivalent sibling root commits) instead of surfacing a raw `git merge-base` exit-code-1 error.
- Verify unborn `HEAD` repositories end-to-end across both local-branch creation and detached checkout.

**Non-Goals:**
- Changing `BranchInfo.remote` in `git/read/branches.rs` to report unconfigured remotes (remote deletion and forge URLs rely on `BranchInfo.remote` naming a configured remote).
- Introducing a new modal to rename a conflicting local branch on checkout.
- Modifying `checkout` or `checkout_remote_branch` IPC parameter lists.

## Decisions

### 1. Keep `BranchInfo.remote` configured-only; fall back in `remoteTrackingCheckoutCandidate`

- **Decision:** Keep `src-tauri/src/git/read/branches.rs` populating `BranchInfo.remote` strictly from `repo.remotes()`. Update `src/lib/remoteBranches.ts::remoteTrackingCheckoutCandidate` so that when `info.kind === BranchKind.Remote` and `info.remote` is `null`:
  - If `branchName` contains `/` (e.g. `origin/release` or `origin/feat/x`), split at the first `/` (`remote = "origin"`, `branch = "release"` / `"feat/x"`). This mirrors the existing first-`/` fallback in `src/lib/remoteAccounts.ts::remoteNameForUpstream` and `src/lib/tagRemoteStatus.ts::splitRemoteRefName`.
  - If `branchName` contains no `/` (e.g. legacy `git-svn` ref `refs/remotes/git-svn`), return `{ remote: "", branch: branchName }`.
  - When `info.remote` is present, keep the exact longest-prefix attribution from Rust so slash-containing configured remotes (`team/origin/feature/a`) still split accurately.
- **Alternative considered:** Populating `BranchInfo.remote` from the first `/` in Rust. Rejected because `branchContextMenuPolicy.ts` uses `info.remote` to enable `Delete <branch> on remote` and forge links, which would falsely appear for `git-svn` and orphaned remote refs.

### 2. Support `remote == ""` and read-only fetch-refspec trackability check in `checkout_remote_branch`

- **Decision:** In `src-tauri/src/git/write/branch_checkout.rs`:
  - Reject empty `branch` explicitly (`ensure_operand(branch)` + `!branch.is_empty()`). Build `remote_ref` as `refs/remotes/{branch}` when `remote.is_empty()`, else `refs/remotes/{remote}/{branch}`.
  - When `!ref_exists(repo, &local_ref)`: check whether `remote_ref` is trackable by opening the repo read-only via `crate::git::read::open(repo)` (the same pattern `git/write/head.rs::run_switch` already uses) and checking `repo.find_remote(remote)` + `remote.fetch_refspecs()` for any refspec where `refspec.dst_matches(&remote_ref)` (via `git2::Refspec::parse(spec, git2::Direction::Fetch)` or `remote.refspecs()`).
    - If trackable: run `run_switch(repo, &["--track", "-c", branch, "--", &remote_ref])`.
    - Otherwise: run `run_switch(repo, &["--no-track", "-c", branch, "--", &remote_ref])`.
  - All mutations remain strictly in `git switch` via `run_switch` (no `libgit2` writes).
- **Alternative considered:** Retrying `git switch --no-track` after parsing stderr from a failed `--track` invocation. Rejected because checking configured remote fetch refspecs directly via `libgit2` avoids spawning two `git switch` processes, avoids locale/wording brittle string matching, and cannot mask genuine failures (missing ref, invalid branch name, dirty tree conflicts).

### 3. Handle no-merge-base (unrelated histories) explicitly in `classify_remote_checkout`

- **Decision:** In `classify_remote_checkout`, after `resolve_rev` succeeds for both `local_ref` and `target`, compute the merge base via a helper that treats `git merge-base` exit code `1` with empty stderr as `Ok(None)` (no common ancestor) while still propagating non-1 exit codes or stderr diagnostics as `Err`. When `merge_base` is `None`, fall through to the existing equivalent-sibling check (`local_parents == target_parents && local_tree == target_tree`) and otherwise return the standard `"Cannot update {local_ref} from {target}: the local and remote branches have diverged."` error.
- **Alternative considered:** Computing `merge_base` in `libgit2`. Using `git merge-base` (or checking `git2::ErrorCode::NotFound` via `repo.merge_base`) are both sound; handling `merge-base` exit-1 / `NotFound` keeps `classify_remote_checkout` consistent with its existing git-CLI structure and avoids changing `run_git` semantics for unrelated callers.

### 4. Route all detached remote checkouts through `checkoutDetached` with ref metadata

- **Decision:** Extend `checkoutDetached` in `src/store/repoWriteActions/checkout.ts` and `src/store/repoTypes/writeActions.ts` with an optional second parameter `opts?: { ref?: string; kind?: "commit" | "remote"; label?: string }`:
  - Defaults preserve exact existing behavior for commit SHAs and tags (`ref = target`, `kind = "commit"`, `label = target.slice(0, 7)`).
  - For detached remote checkouts, callers pass `checkoutDetached(\`refs/remotes/${b}\`, { ref: b, kind: "remote", label: b })`:
    - Sends `api.checkout(summary.path, "refs/remotes/" + b, true)` (`CheckoutMode::Detached` -> `git switch --detach -- refs/remotes/<b>`), immune to ambiguity with any same-named local branch or pathspec.
    - Records `{ ref: b, kind: "remote", label: b }` in `checkoutPending` so `RefPill` spins on the exact remote pill and progress/output cards display `origin/release` instead of `origin/`.
  - Update `BranchContextMenu.tsx` / `branch-context-menu/context.ts` / `quickActions.tsx`:
    - Thread `checkoutDetached` into `BranchMenuContext`.
    - For `isRemote && remoteCheckout`: show `"Checkout <branch>"` (`checkoutRemoteBranch`) AND `"Checkout <b> detached"` (`checkoutDetached(\`refs/remotes/${b}\`, { ref: b, kind: "remote", label: b })`) regardless of whether a local branch already exists.
    - For `isRemote && !remoteCheckout`: `"Checkout <b> (detached)"` calls `checkoutDetached(\`refs/remotes/${b}\`, { ref: b, kind: "remote", label: b })` instead of `checkoutBranch(b)`.
  - Update `RefPill.tsx`: double-clicking a remote pill calls `checkoutRemoteBranch` when `remoteCheckout` resolves, and falls back to `checkoutDetached(\`refs/remotes/${name}\`, { ref: name, kind: "remote", label: name })` instead of `checkoutBranch(name)`.
  - Update `checkoutRemoteBranch` in `src/store/repoWriteActions/checkout.ts`: compute `pendingRef = remote ? \`${remote}/${branch}\` : branch` so single-segment `refs/remotes/git-svn` pending pills match `RefLabel { name: "git-svn", kind: "remote" }`.
- **Alternative considered:** Adding a separate `checkoutRemoteDetached` store action. Extending `checkoutDetached` with optional metadata avoids duplicating `runPendingCheckout` + `withCheckoutFeedback` plumbing while staying backwards-compatible with every existing `checkoutDetached(sha)` caller and mock.

### 5. Size-ceiling and coverage-ratchet plan

- `src-tauri/src/git/write/branch_checkout.rs` is at 321 production lines (251–400 "Look" band; inline tests are measured separately by `scripts/check-file-sizes.mjs`). Adding `remote_ref_is_trackable` and unrelated-history `merge-base` handling adds ~40 lines (~360 total, still under the 400 ceiling); if it approaches 400 during implementation, extract `classify_remote_checkout` + `remote_ref_is_trackable` into `branch_checkout/classify.rs` with `branch_checkout.rs` as facade per `architecture-rules-rust.md §6`.
- `src/store/repoWriteActions/checkout.ts` (267 lines) and `src/components/chrome/overlays/menus/BranchContextMenu.tsx` (221 lines) stay well under 400 lines.
- `src/components/chrome/overlays/branchMenu.test.tsx` is at **1170 lines** (30 lines below the 1200-line `TEST_CEILING`). Only update the existing detached-checkout test assertion in place there; place all new remote-checkout context menu tests in a focused sibling test file `src/components/chrome/overlays/branchMenuRemoteCheckout.test.tsx` so `bun run sizes` stays green.
- `bun run test:coverage && bun run coverage` must pass after all frontend edits (`src/lib/remoteBranches.ts`, `checkout.ts`, `quickActions.tsx`, `RefPill.tsx`).

## Risks / Trade-offs

- **Showing "Checkout `<remote>/<branch>` detached" on remote-only branches adds one menu item to `BranchContextMenu` for remote refs** → Keeps the menu predictable (detached inspection is always available without first creating a local branch) and matches the existing localized `menus.branch.checkoutDetached` string across all locales with no new i18n keys required.
- **`git2` refspec matching vs. `git switch --track` edge cases (e.g., negative refspecs or `branch.autoSetupMerge` overrides)** → `remote.refspecs()` exposes `is_negative()` / `direction()` / `dst_matches(&remote_ref)`. Checking positive fetch refspecs matching `remote_ref` and excluding any matching negative fetch refspec matches Git's own remote-ref mapping semantics cleanly.
- **Ambiguous display name when both local `origin/feature` and remote `origin/feature` exist** → Passing `refs/remotes/${b}` to `checkoutDetached` ensures detached remote checkout never accidentally targets a local branch with a slash-prefixed name.
