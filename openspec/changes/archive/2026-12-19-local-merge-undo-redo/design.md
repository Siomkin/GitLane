# Design

## Context

See `proposal.md` for motivation and scope.

GitLane enforces a strict read/write engine split and four-layer IPC contract (+ remote `gitlane-agent` classification):
- Read-only repo state uses `libgit2` (`git2`, no network) under `src-tauri/src/git/read/`, always wrapped in `async fn` + `blocking(move || …)` with fresh `Repository::discover` per call.
- Repo mutations shell out to real `git` via `run_git` / `run_git_env` under `src-tauri/src/git/write/` (no re-export facade). Hard resets MUST run through `hard_reset_lease`'s `ValidatedScope` + `--no-replace-objects` (`write/reset.rs`).
- Every list response declares a documented cap and `truncated` flag in `docs/rules/architecture-rules-rust.md` §1a.
- Every Tauri command is classified as either remote-capable (`agent/dispatch.rs`) or `LOCAL_ONLY` (`commands/registration_tests/remote_split.rs`).
- Frontend files obey a hard 400-line ceiling (`bun run sizes`), strict downward imports (`oxlint.config.ts`), and zero runtime import cycles (`bun run cycles`).

## Goals / Non-Goals

**Goals:**
- Derive the current branch's local merge history and Back / Forward cursor directly from `refs/heads/<branch>`'s reflog in Rust (`libgit2`) with bounded I/O and zero app-managed undo storage.
- Execute clean, adjacent Back / Forward steps in one click while enforcing branch/HEAD compare-and-swap, zero tracked changes, zero untracked obstructions, and `hard_reset_lease`'s `ValidatedScope` on the backend.
- Reuse the existing `preview_reset(..., "hard", branch)` confirmation dialog and `resetBranchTo` pipeline whenever the working tree is dirty, untracked obstructions exist, commits were added after the merge, or the user jumps across non-adjacent steps in the dropdown.
- Unify local merge Back / Forward and step history inside the existing **Recover** toolbar button's popover (zero new toolbar buttons, plus an **"Open full Reflog recovery…"** footer) alongside `⌘Z` / `⌘⇧Z` customizable shortcuts and post-step inverse-action toasts.
- Support both local and `ssh://` remote repositories identically.

**Non-Goals:**
- Generalizing undo/redo to rebase, reset, cherry-pick, commit, or stash in this change.
- Persisting branch-switch history or re-running `git merge` for GC'd commits.
- Changing `commit_graph` layout or `ReflogRecoveryDialog`.

## Decisions

### 1. Engine selection & four-layer IPC contract (+ remote agent)

| Command | Engine | Layer 1 (Impl) | Layer 2 (Command + Handler) | Layer 3 (Types) | Layer 4 (TS API + Schema) | Layer 5 (Remote) |
| --- | --- | --- | --- | --- | --- | --- |
| `list_merge_history` | **libgit2 read** | `src-tauri/src/git/read/merge_history.rs` (re-exported from `git/read.rs`) | `commands/branches.rs` + `lib.rs` `generate_handler!` | `git/types/merge_history.rs` (re-exported from `git/types.rs`) | `src/lib/api/git/branches.ts` + `types/mergeHistory.ts` + `schemas/mergeHistory.ts` | `agent/dispatch.rs` (remote-capable) |
| `step_merge_history` | **git CLI write** (via `hard_reset_lease`) | `src-tauri/src/git/write/history/merge_step.rs` (called via `git::write::history::step_merge_history`) | `commands/branches.rs` + `lib.rs` `generate_handler!` | `git/types/merge_history.rs` + `git/types/requests.rs` | `src/lib/api/git/branches.ts` + `types/mergeHistory.ts` + `schemas/mergeHistory.ts` | `agent/dispatch.rs` (remote-capable) |

- **Why `commands/branches.rs`?** It already owns `merge_branch`, `fast_forward_branch`, and `reset_to` (162 lines), keeping all local-merge IPC wrappers co-located in one command module and its mirrored `src/lib/api/git/branches.ts`.
- **No new Tauri plugins or JS dependencies:** Verified against `docs/tauri-plugin-decisions.md`; zero plugin, capability, CSP, or `package.json` additions.

### 2. Reflog parsing, entry recognition, and cursor derivation (Rust)

`git::read::merge_history::list_merge_history(path: &str, limit: usize) -> Result<MergeHistory, git2::Error>` opens the repo fresh inside `blocking()` and inspects `HEAD`:
- **Detached / unborn HEAD:** If `HEAD` is unborn or not a symbolic `refs/heads/<branch>` ref, return `MergeHistory { branch: None, head_oid, steps: [], back_index: None, forward_index: None, forward_blocked_by_gc: false, truncated: false }` immediately.
- **Reflog scan bounds:** Read `repo.reflog(&format!("refs/heads/{branch}"))` newest-first. Enforce two named constants documented in `docs/rules/architecture-rules-rust.md` §1a:
  - `DEFAULT_MERGE_HISTORY_LIMIT = 120`, `MAX_MERGE_HISTORY_LIMIT = 500` (clamped at command boundary, matching `list_reflog`).
  - `MAX_MERGE_REFLOG_SCAN = 2_000` raw reflog entries inspected so a huge commit-heavy reflog with few merges never stalls the worker.
  - Set `truncated = true` if either the step limit or the raw scan cap stopped iteration while more entries remained.
- **Entry recognition:** Skip entries where `id_old().is_zero()`, `id_new().is_zero()`, or `id_old() == id_new()`. Recognize a reflog message `msg` as a local merge step if:
  1. `msg` starts with `"merge "` and contains `": Fast-forward"` → `kind = MergeStepKind::FastForward`, `source` = text between `"merge "` and `": Fast-forward"`.
  2. `msg` starts with `"merge "` and contains `": Merge made by "` → `kind = MergeStepKind::MergeCommit`, `source` = text between `"merge "` and `": Merge made by "`.
  3. `msg` starts with `"commit (merge): "` (resolved conflicted merge committed via `git commit` or GitLane's ConflictWorkspace) → `kind = MergeStepKind::MergeCommit`, `source` = cleaned subject after `"commit (merge): "` (stripping leading `"Merge branch '…'"` quotes cleanly or keeping the subject).
  - Entries starting with `"pull "` or `"reset: "` do not match, excluding pull fast-forwards and Back/Forward resets cleanly.
  - If `source` is a 40/64-hex raw OID (e.g. from `git merge --ff-only <oid>`), preserve it or expose a short display label so the UI renders 7-char short OIDs rather than 40-char hashes.
- **Object availability & step status:** For each recognized step:
  - `before_available = repo.find_commit(before_oid).is_ok()`
  - `after_available = repo.find_commit(after_oid).is_ok()`
  - `is_active = after_available && (after_oid == head_oid || repo.graph_descendant_of(head_oid, after_oid).unwrap_or(false))`
  - `status`: `MergeStepStatus::Active` if `is_active`, else `MergeStepStatus::Undone`.
- **Cursor derivation (computed once in Rust):**
  - `back_index`: index of the first (newest) step where `status == Active && before_available`.
  - `forward_index`: index of the first (newest) step where `before_oid == head_oid && after_available`.
  - `forward_blocked_by_gc`: `true` if `forward_index.is_none()` and there exists a step with `before_oid == head_oid && !after_available` (lets the disabled tooltip explain that the original merge commit was garbage-collected).
  - `back_requires_confirm`: `back_index` step has `after_oid != head_oid` (commits exist after the merge).

**Alternative considered:** Running `git reflog` via subprocess. Rejected because `git log -g` cannot format old OIDs cleanly without custom `git reflog --format` parsing and spawning a subprocess on every repo refresh is slower than an in-process `libgit2` reflog read (the exact reason `git/graph/stashes.rs` uses `repo.reflog`).

### 3. Recording non-checked-out fast-forwards in `fast_forward.rs`

In `src-tauri/src/git/write/history/fast_forward.rs`, change the non-checked-out `git update-ref` invocation from:
```rust
run_git(repo, &["update-ref", &destination, target_oid, expected_branch_oid])
```
to include `-m` with `format!("merge {target_oid}: Fast-forward")`. This requires no IPC signature change and matches the exact reflog message format `git merge --ff-only <target_oid>` writes when the branch is checked out.

### 4. Guarded clean-step write command & confirmation fallback

New Rust module `src-tauri/src/git/write/history/merge_step.rs`:
- Input (`MergeHistoryStepRequest`, camelCase serde):
  - `expected_branch: String`
  - `expected_head_oid: String`
  - `target_oid: String`
  - `direction: MergeStepDirection` (`Back` | `Forward`, closed-set enum per `ipc/commands`)
- Output (`MergeHistoryStepOutcome`, tagged camelCase enum):
  - `Applied { output: String }`
  - `NeedsConfirmation { reason: MergeStepConfirmReason }` (`DirtyWorktree` | `UntrackedObstructions`)
- Execution under `lock_index_writes(repo)`:
  1. `ensure_exact_oid(&request.expected_head_oid)?` and `ensure_exact_oid(&request.target_oid)?`.
  2. Verify checked-out branch & tip CAS: `ensure_expected_branch_tip`, `hard_reset_lease::ensure_source_is_checked_out`, `ensure_expected_head(repo, Some(&expected_branch), Some(&expected_head_oid))`. Any mismatch returns `WriteError::stale(...)` (`kind: "staleLease"`).
  3. `ensure_commit_exists(repo, &request.target_oid)?`.
  4. Check working tree cleanliness directly on disk:
     - `!hard_reset_lease::preview_tracked_changes(repo, 1)?.is_empty()` → return `Ok(NeedsConfirmation { reason: DirtyWorktree })` without mutating.
     - `!hard_reset_lease::preview_untracked_obstructions(repo, &request.target_oid)?.is_empty()` → return `Ok(NeedsConfirmation { reason: UntrackedObstructions })` without mutating.
  5. Capture a fresh exact-state lease (`hard_reset_lease::capture(repo, &request.target_oid)?`) and immediately validate at mutation boundary (`hard_reset_lease::validate_at_mutation_boundary(...)`), then run `validated.run(&["--no-replace-objects", "reset", "--hard", &request.target_oid])?`.
  6. Return `Ok(Applied { output })`.

**Why return `NeedsConfirmation` instead of an error when dirty?** Because the user asked to step Back/Forward and a dirty tree is a normal workflow branch that should seamlessly open the existing `preview_reset` confirmation dialog, not show an error toast! Meanwhile, a moved branch / moved HEAD IS a real race and fails with `WriteError::stale` (`staleLease`).

**Frontend orchestration (clean vs confirm path):**
- Whenever the frontend already knows confirmation is needed — dirty tracked/staged changes (`workCount > 0`), `HEAD != step.after` (for Back — commits created after the merge), `HEAD != step.before` (for Forward), or any non-adjacent jump from the history dropdown — it goes directly to `previewConfirm` + `api.previewReset(path, targetOid, "hard", branch)` + `resetBranchTo(branch, targetOid, "hard", preview)`.
- Otherwise (clean & adjacent), it calls `api.stepMergeHistory(...)`:
  - On `Applied`: refreshes the repo and shows the inverse-action toast (**Forward** after Back, **Back** after Forward).
  - On `NeedsConfirmation`: seamlessly falls back into the same `previewConfirm` + `api.previewReset` + `resetBranchTo` flow.
- After confirmation-dialog execution succeeds (when initiated by merge Back/Forward/jump), also show the inverse-action toast!
- All stepping actions are wrapped in `unlessCheckingOut(get, ...)` (so they never race an active checkout) and guarded by repo ownership (`captureOwner` / `ownerIsCurrent`) so a toast's **Back** / **Forward** button is a safe no-op if the user switched repositories.

### 5. Frontend state, store slice, toolbar folder module, and shortcuts

- **Zustand store (`useRepo`):**
  - Add `mergeHistory: MergeHistory | null` and `mergeHistoryError: string | null` to `src/store/repoTypes/data.ts` (reset to `null` in `publishSwitch.ts` on repo switch).
  - Load `api.listMergeHistory(summary.path)` as a best-effort secondary read in `src/store/repoLifecycle/sideEffects.ts` (on repo open) and in `src/store/repoRefreshActions.ts` + `src/store/repoRefresh/publish.ts` (on full refreshes, alongside `stashes` / `worktrees`, never on `scope: "worktree"`). Preserve prior `mergeHistory` and record `mergeHistoryError` on read failure (honoring `ipc/commands`'s "Failed background reads are surfaced, not blanked").
  - Create a dedicated write-action slice `src/store/repoWriteActions/mergeHistory.ts` (composed into `src/store/repoWriteActions.ts`) exposing `stepMergeHistory(step, direction)` and `jumpMergeHistory(step)` so `repoWriteActions/history.ts` does not grow.
- **Toolbar folder module (`src/components/chrome/action-bar/merge-history/`):**
  Following `provider-indicator/` (`ProviderIndicator.tsx` + `ProviderPopover.tsx` + `model.ts` + `model.test.ts` + `index.ts`):
  - `MergeHistoryControls.tsx` — replaces the bare **Recover** `ToolbarAction` in `ActionBar.tsx` (adding **zero** new toolbar icons): renders the existing `Recover` `ToolbarAction` with a subtle accent indicator dot when a Back or Forward merge step is ready; stays enabled whenever a repo is open (`!!summary`), opens `MergeHistoryPopover`, uses `useDismiss`, and closes the branch navigator (`onOpen={m.closeNav}`) when opened.
  - `MergeHistoryPopover.tsx` — non-modal disclosure popover (matching `ProviderPopover.tsx`) structured as a viewport-bounded flex column (`flex flex-col overflow-hidden max-h-[min(520px,calc(100vh-116px))]`) so top actions and the Reflog footer can never clip off-screen:
    1. Pinned (`flex-none`) header showing `Local merge history`, current branch pill, and step count.
    2. Pinned (`flex-none`) two-column action strip at the top with one-click **Undo merge / Back** (`⌘Z`) and **Redo / Forward** (`⌘⇧Z`) buttons (each displaying its exact enabled target tooltip or disabled reason).
    3. Independently scrollable (`flex-1 min-h-0 overflow-y-auto overscroll-contain`) list of recent local merge steps (`MergeHistoryRow`) showing relative timestamp (locale-aware), `source → branch`, merge kind & short OID, and status pill (`Active` / `Undone` / `Unavailable`), or concise empty/detached/in-conflict hint when none exist, plus truncation note if `truncated`.
    4. Pinned (`flex-none`) always-visible footer action **"Open full Reflog recovery…"** that closes the popover and invokes `onOpenRecovery()` (`ReflogRecoveryDialog`).
  - `MergeHistoryRow.tsx` — single presentational row component.
  - `model.ts` + `model.test.ts` — pure view-model helpers deriving Recover trigger dot/tooltip state, popover Back/Forward button enabled state & localized tooltips (enabled action vs exact disabled reason: detached HEAD, active conflict operation, GC'd commit, read error, or no merges), row target OID & click action (`before` for active, `after` for undone, disabled if target unavailable), and whether direct execution vs confirmation applies.
  - `useMergeHistoryActions.ts` — thin hook bridging `useRepo`, `useUi` (`requestConfirm`), and `useNotifications` (`notify` with inverse `NotifyAction`).
  - `index.ts` — public barrel exporting `MergeHistoryControls` and `useMergeHistoryActions`.
- **Keyboard shortcuts (`src/lib/shortcuts/registry.ts` + `src/components/chrome/useShortcuts.ts`):**
  - Add `ShortcutId.MergeBack = "mergeBack"` (`{ mod: true, code: "KeyZ" }`, `ShortcutScope.History`, `ShortcutKind.Global`) and `ShortcutId.MergeForward = "mergeForward"` (`{ mod: true, shift: true, code: "KeyZ" }`, `ShortcutScope.History`, `ShortcutKind.Global`).
  - Neither is added to `TERMINAL_SAFE_SHORTCUT_IDS`, so `Ctrl+Z` / `⌘Z` stays untouched inside the integrated terminal; `useShortcutDispatch` already returns early when `isTextEntry(event.target)` or `overlayOpen(uiState)`.
  - In `useShortcuts`, bind both to `runMergeBack` / `runMergeForward` with `enabled: () => canMergeBack` / `canMergeForward` so disabled states don't swallow `⌘Z` / `⌘⇧Z`.
- **Icons & Localization:**
  - Add clean stroke icons (`UndoIcon` / `RedoIcon` or `ArrowUndoIcon` / `ArrowRedoIcon` + `ChevronDownIcon` if not already in `components/ui/icons.tsx`) inheriting `currentColor`.
  - Add all new UI strings (toolbar labels, tooltips, dropdown header/rows/badges/empty state, confirm dialog titles/copy, toast titles/actions, shortcut names) across all 6 shipped locales (`de`, `en`, `es`, `fr`, `ru`, `zh-CN`).

### 6. Size-ceiling plan (`bun run sizes`)

Several touched files are already in the 250–400 line look band:
- `src/store/repoRefreshActions.ts` (392 lines): keep the addition minimal (≤ 4 lines in `Promise.all` + pass-through to `planRefreshPublication`); if adding `mergeHistory` pushes it over 400 lines, extract the `Promise.all` secondary-read launcher into `src/store/repoRefresh/reads.ts` in the same change.
- `src/store/repoWriteActions/history.ts` (329 lines): **do not add merge-step actions here** — put them in a new sibling slice `src/store/repoWriteActions/mergeHistory.ts` (≤ 140 lines).
- `src/components/chrome/action-bar/ActionBar.tsx` (256 lines) and `useActionBarModel.ts` (314 lines): keep merge-history logic inside `src/components/chrome/action-bar/merge-history/` (each file ≤ 180 lines); `ActionBar.tsx` only renders `<MergeHistoryControls … />` and `useShortcuts` receives the two callbacks from `useMergeHistoryActions()`.
- `src/store/repoTypes/data.ts` (341 lines): adds only 2 fields (`mergeHistory`, `mergeHistoryError`) + initial values (~8 lines, stays well under 400).
- `src-tauri/src/commands/branches.rs` (162 lines): adding 2 small command wrappers keeps it ~205 lines.

## Risks / Trade-offs

- **Localized or custom reflog messages from non-standard git wrappers** → GitLane pins `LC_ALL=C` for its own git writes, and standard English `git merge` writes `merge <arg>: Merge made by …` / `merge <arg>: Fast-forward` / `commit (merge): …`. Non-English terminal git configs may localize `"Merge made by …"` or `"Fast-forward"`; mitigation: recognize any `merge ` reflog entry whose message contains `": "` (excluding aborted/no-op entries where `old == new`), classifying `: Fast-forward` as fast-forward and 2+-parent `after` commits as merge commits (falling back to parent count via `libgit2` when the message suffix is localized!). This makes terminal `git merge` work even for users with localized terminal git!
- **GC'd merge commit after 30+ days** → Checking `repo.find_commit` on both `before` and `after` prevents broken resets and surfaces a clear unavailable state in the tooltip and dropdown instead of silently re-merging a moved branch.
- **Dirty tree race between UI click and backend execution** → Closed by re-checking tracked changes and untracked obstructions inside `step_merge_history` under `lock_index_writes`, returning `NeedsConfirmation` without mutating, and running `git reset --hard` exclusively through `hard_reset_lease`'s `ValidatedScope`.
- **Shortcuts conflicting with native text undo** → Avoided by relying on `useShortcutDispatch`'s existing `isTextEntry`, `overlayOpen`, and `!isTerminalSafeBinding` guards, plus returning `enabled: false` when no merge step is available.
