# Design

## Context

See [proposal.md](proposal.md) for motivation and [specs/conflicts/resolution/spec.md](specs/conflicts/resolution/spec.md) for behavioral requirements.

Currently (on `latest` / `v2.20.0`):
- `src-tauri/src/git/conflicts/content.rs` (`conflict_file`) only reads the worktree file containing Git's conflict markers (`<<<<<<< / ======= / >>>>>>>`). Because Git has already auto-merged non-conflicting hunks into the worktree context, the frontend cannot distinguish one-sided non-conflicting changes from unchanged context or inspect stage 1 (`Base`) unless the user enabled `merge.conflictStyle=diff3`.
- `src/features/conflicts/useConflictResolver.ts` defaults editor mode to `"inline"`, renders a 2-over-1 layout across `SplitConflict.tsx` (`245` lines), `SplitPane.tsx` (`178` lines), and `outputBlocks.ts` (`79` lines) using `VirtualLines` (introduced in `#802`) with three unsynced scroll containers, uses a minimal JS-only tokenizer (`conflictModel/tokenize.ts`) without word-level diff highlights, limits editing to boxed per-hunk `<textarea>` cards (`OutputHunk.tsx`), and keeps `selected` pinned on the just-staged file after staging.
- `src/features/conflicts/conflict-workspace/ConflictWorkspace.tsx` mounts both `useConflictResolver` and `useAiResolveRuns` inside the workspace component, and `src/store/centerView.ts` hard-gates `if (input.inConflict) return "conflict"`, preventing the user from inspecting the commit graph, commit diffs, or working tree while an operation is in progress.

## Goals / Non-Goals

**Goals:**
- Supply `base` (stage 1), `ours` (stage 2), and `theirs` (stage 3) blobs from `libgit2` in `conflict_file` with ODB header size pre-checks, symlink/special-mode refusal, 8 MiB per-stage cap, UTF-8/NUL checks, and backward-compatible remote-agent fallback.
- Deliver a virtualized IDEA-style 3-column merge view (`Yours | Result | Theirs`) as the default conflict mode, with a single shared vertical scroller over height-aligned rows, boundary connector gutters (`»` / `«` / `×`), one-click **Apply non-conflicting** with an explicit pending-hunk staging gate, `All Left` / `All Right`, toggleable **Base** ancestor strip, word-level diff highlighting, CRLF-safe direct editing in `Result` (both conflict hunks and surrounding lines), and full compatibility with `Inline`, `ai-resolve`, and GL-180 disk revalidation.
- Auto-advance to the next unresolved file on stage (with opt-out toggle) and allow collapsing the `Conflicted files` sidebar into a compact header switcher.
- Allow minimizing/re-entering `ConflictWorkspace` (`Browse repo` / `Resume resolving`) without losing unsaved per-file conflict drafts or cancelling in-flight AI resolve runs, while gating commit/discard actions and respecting `unmerged`/`carry` operation rules.
- Keep all Rust and React files comfortably under the `bun run sizes` ceiling (<= 250 lines target; hard limit 400).

**Non-Goals:**
- No new Tauri plugins, Cargo crates, or npm/bun dependencies (checked against `docs/tauri-plugin-decisions.md`; everything builds on existing `git2`, `@tanstack/react-virtual` / `VirtualLines`, `wordDiff.ts`, `highlight/index.ts`, and pure TypeScript line-diffing).
- No changes to write engines: all writes (`resolve_conflict_file`, `accept_conflict_side`, `mark_conflict_resolved`, `reconflict_file`, `continue/abort/skip`) stay on real `git` CLI in `src-tauri/src/git/write/conflict_resolution.rs`.
- No changes to `InlineConflict.tsx` rendering behavior beyond remaining available via the `3-Way | Inline` mode switcher and sharing conflict hunk decisions.
- No redesign of AI conflict resolution prompts or session semantics (`features/conflicts/ai-resolve/`); only targeted wiring updates are made so `landProposal.ts` targets `"three-way"` (and applies pending non-conflicting hunks), and active AI runs survive minimizing.

## Decisions

### 1. Engine Choice & 4-Layer IPC Contract
- **Read engine:** `libgit2` via `src-tauri/src/git/conflicts/content.rs` (async `blocking(move || ...)` command, opening and dropping `git2::Repository` inside the closure).
- **Write engine:** Unchanged `git` CLI via `src-tauri/src/git/write/conflict_resolution.rs`.
- **IPC extension (no new command needed):** Extend `ConflictFileContent` rather than introducing a second IPC round-trip (which would also double SSH latency on remote repos):
  1. **Rust impl:** `src-tauri/src/git/conflicts/content.rs` — when `stage == ConflictStage::Unmerged`, capture the matching `git2::IndexConflict` entry (`ancestor`, `our`, `their`) while verifying the path is conflicted, then inspect each present stage via a helper `read_stage_blob(&repo, entry)`:
     - Check `is_special_mode(entry)` (`0o120000` symlink / `0o160000` submodule gitlink) **before** touching the ODB (a gitlink has no blob in the ODB and `find_blob` would error).
     - Check `repo.odb()?.read_header(entry.id)` uncompressed size against `MAX_WORKTREE_TEXT_BYTES` (8 MiB) **before** calling `repo.find_blob(entry.id)` so an oversized binary/generated blob is rejected in O(1) without allocating it in memory.
     - Read the blob, reject NUL bytes and invalid UTF-8.
     - **Stage degradation policy:** If `our` or `their` is special-mode, oversized, NUL-containing, or invalid UTF-8, return `binary: true` (plus `too_large: true` when over cap) so the UI routes to the whole-file picker. If `ancestor` (stage 1) is absent, special-mode, oversized, binary, or invalid UTF-8 while `our` and `their` are valid text, set `base: None` (degrading cleanly like an add/add conflict rather than blocking a valid text merge). When `stage == ConflictStage::Resolved`, leave `base`, `ours`, `theirs` as `None`.
     - Update the response-bounds table in `docs/rules/architecture-rules-rust.md` §1a to document the per-stage 8 MiB cap (up to 32 MiB combined across worktree + 3 stages, well within `agent/protocol.rs`'s `MAX_FRAME` of 256 MiB with zlib compression).
  2. **Command + handler + remote dispatch:** `commands/conflicts.rs::conflict_file`, `src-tauri/src/lib.rs`, and `src-tauri/src/agent/dispatch.rs` (`REMOTE_COMMANDS`) already register `conflict_file` with identical parameters `(path, file, resolved)` — verify with `cargo test` registration tests.
  3. **Serde camelCase types:** `src-tauri/src/git/types/conflicts.rs` adds `pub base: Option<String>`, `pub ours: Option<String>`, `pub theirs: Option<String>` on `ConflictFileContent` (`Serialize`-only; omit `#[serde(default)]`).
  4. **TS API & Zod schema:** `src/lib/api/git/types/conflicts.ts` adds `base: string | null`, `ours: string | null`, `theirs: string | null`. `src/lib/api/schemas/conflicts.ts` declares `z.string().nullable().default(null)` for each so older remote `gitlane-agent` builds that omit the new keys parse cleanly to `null` and satisfy `assertEqual<z.infer<typeof conflictFileContentSchema>, ConflictFileContent>(true)`.

*Alternative considered:* Adding a separate `conflict_stages` command. Rejected because it requires two IPC calls per file selection (two SSH round-trips on remote repos), risks index/worktree skew between the two reads, and adds unnecessary command surface.

### 2. Unified Three-Way Block Model, CRLF Safety & External-Edit Reconciliation
- **CRLF normalization & preservation:** `libgit2` object-database blobs (`base`, `ours`, `theirs`) store LF (`\n`), whereas the worktree copy (`content`) uses CRLF (`\r\n`) on Windows / `core.autocrlf=true` repositories.
  - Detect the worktree file's EOL style (`eol = content.includes("\r\n") ? "\r\n" : "\n"`) and trailing newline (`endsWithNewline(normalizedContent)`).
  - Normalize `\r\n` → `\n` across `base`, `ours`, `theirs`, and `content` before diffing, parity-checking, or rendering; re-apply `eol` and `trailingNewline` (preserving empty files as `""` without a spurious newline) when assembling the merged output text for `resolve_conflict_file`.
- **Block partitioning (`src/features/conflicts/three-way/threeWayDiff.ts`):** Run a line-level Myers O(N·D) diff of `base → ours` and `base → theirs`, then partition the file into ordered blocks:
  - `context`: unchanged on both sides.
  - `left-only` (non-conflicting): changed only in `ours` relative to `base`.
  - `right-only` (non-conflicting): changed only in `theirs` relative to `base`.
  - `both-same` (auto-convergent non-conflicting): both sides made the exact same edit relative to `base`.
  - `conflict`: overlapping or divergent edits from `ours` and `theirs`.
- **Add/add conflicts (`base === null`, `ours !== null`, `theirs !== null`):** Treat `base` as `""`; identical lines yield `context`, differing regions yield `conflict` hunks (and the Base drawer displays "No common ancestor").
- **Canonical reconciliation with `parseConflict(content)` (one decision identity across `3-Way`, `Inline`, `ai-resolve`, and GL-180):**
  - After computing 3-way blocks, verify full structural parity against `parseConflict(normalizedContent)`: the auto-merged text (non-conflicting blocks applied, context/both-same unchanged) and every `conflict` block's `(ours, theirs)` must match `parseConflict(normalizedContent)`'s `ctx` and `cf` regions in exact order.
  - When parity holds, every 3-way `conflict` block binds to its corresponding `parseConflict` `regionIdx` and `hunkFingerprint(region)`. That guarantees `choices[path::regionIdx]` is 100% shared across `3-Way`, `Inline`, `ai-resolve`'s `alignProposal`/`landProposal`, and GL-180 `printsOf` — switching modes or landing AI answers never mis-indexes a hunk.
  - When parity fails (external edits to either a conflict hunk or a context line on disk, custom `.gitattributes` merge driver, `zdiff3`/histogram conflict boundary divergence, or missing stages from an older remote agent), fall back cleanly to the marker-derived `parseConflict(normalizedContent)` model in 3-column mode (`Apply non-conflicting` hidden, while stage-1 `Base` remains viewable in the drawer if available). External worktree edits are never silently overwritten.
- **Explicit non-conflicting staging contract (zero silent reversion):**
  - On open (when 3-way stage parity holds), non-conflicting blocks (`left-only`, `right-only`) start **pending** (clearly tinted and counted in `Apply non-conflicting (N)`), matching IDEA's explicit review-and-apply model. Non-conflicting decisions (`"apply" | "ignore"`) live in `nonConflictChoices` keyed by block content fingerprint.
  - Clicking **Apply non-conflicting** marks every pending `left-only` and `right-only` block as `"apply"` in one click without touching `conflict` blocks. Each non-conflicting block also offers gutter `»`/`«` (apply) and `×` (ignore).
  - Clicking **All Left »** resolves every undecided `conflict` block to `ours` and applies pending `left-only` blocks (leaving pending `right-only` blocks untouched so the user never silently drops the incoming branch's unrelated changes); **« All Right** mirrors this for `theirs` / `right-only`.
  - **Staging gate:** In 3-way stage mode, a file is ready to stage **only when** every `conflict` block is resolved **and** zero non-conflicting blocks remain pending (each is either applied or explicitly ignored). While conflicts are all resolved but non-conflicting blocks remain pending, `Mark resolved & next` stays disabled and the footer prompts the user to apply or ignore the remaining non-conflicting changes. (If the user switches to `Inline` mode and stages there, `Inline` builds from the marker-parsed worktree file where Git already auto-merged non-conflicting changes.)
- **GL-180 validation for context edits & AI resolve:**
  - Store edited context blocks as `contextEdits: Record<string, { from: string; blocks: Record<number, string[]> }>` keyed by file `path` with the exact worktree `from` snapshot they were edited against (matching `fileText[path].from`). If the worktree file changes on disk, `applyFresh` drops stale `contextEdits` and `stagePlanFor` returns `{ action: "skip" }` ("changed on disk").
  - Update `stagePlanFor` in `conflictWorkspaceModel.ts` so a file with active `contextEdits` or pending non-conflicting hunks never bypasses validation via `stageAsIs`.
  - Update `src/features/conflicts/ai-resolve/landProposal.ts` to switch to `"three-way"` (replacing `"split"`) and mark pending non-conflicting blocks as `"apply"` when landing aligned hunk picks/custom text (because the AI prompt was built from the worktree file, which already includes Git's non-conflicting merges).

### 3. Virtualized Single-Scroller 3-Column UI, Word Diffs & Full Result Editing
- **Default mode:** Change initial `EditorMode` in `src/lib/conflictTypes.ts` / `useConflictResolver` from `"inline"` to `"three-way"` (retiring `"split"`, while preserving `"inline"` in the `3-Way | Inline` segmented control).
- **Single shared vertical scroller + virtualization (preserving `#802`):**
  - Layout uses a 5-track CSS grid: `minmax(0, 1fr) 34px minmax(0, 1.08fr) 34px minmax(0, 1fr)` (`Yours | Left Gutter | Result | Right Gutter | Theirs`).
  - `threeWayModel.ts` derives height-aligned visual rows (`alignedRows`, fixed `LINE_H = 20px` matching `SplitPane`/`OutputHunk`/`VirtualLines`) by padding shorter columns within each block — including dynamically matching `Result`'s live line count when `Both` or manual edits grow a block.
  - Because all three columns share identical vertical pixel coordinates per row, mount them inside **one shared vertical scroll container** driven by a single `@tanstack/react-virtual` virtualizer (`useVirtualRows` / `VirtualLines`), with independent horizontal scroll per code column. This eliminates `useSyncedScroll.ts` completely (zero WebKit momentum/rubber-band jitter, zero feedback loops, and O(viewport) DOM nodes even on 20,000-line files).
  - The two `34px` connector gutters paint SVG connector ribbons **only for blocks intersecting the visible viewport range**, with `»` / `«` and `×` action controls anchored to each visible active block.
- **Word-level diff & syntax highlighting (clean layer boundary):**
  - Extract the `Tokens` renderer from `src/features/review/DiffLineText.tsx` into `src/components/ui/CodeTokens.tsx` (domain-free; imports only `@/lib/highlight`, `@/lib/wordDiff` types, and `@/hooks/useResolvedTheme`, permitted by `UI_PURITY` in `oxlint.config.ts`) and reuse it in both `DiffLineText.tsx` and `three-way/ThreeWayPane.tsx` (avoiding cross-feature `conflicts → review` imports).
  - Pair each changed line on `Yours`/`Theirs` against its corresponding `Base` line (or against the opposite side when `Base` is empty/divergent) using `wordDiff()` from `src/lib/wordDiff.ts`, passing `languageForPath(file.path)` to `highlight()` (`src/lib/highlight/index.ts`).
- **Direct Result editing (hunks + context):**
  - Inside `Result`, each conflict block can be edited directly via a syntax-highlighted transparent-textarea editor (matching `FileEditor.tsx` / `OutputHunk.tsx` metrics), and context blocks become editable on click/focus (stored in `contextEdits[path].blocks[blockIdx]` with per-block `Undo`), so editing an import or helper above Conflict 1 preserves per-hunk `Undo` and `All Left` / `All Right` on every conflict block.
- **Optional Base Ancestor Strip:** Toggled by the `Base` button in the editor header; renders a compact docked drawer below the 3 columns showing the stage-1 ancestor lines for the currently focused conflict block (updating on conflict nav `↑` / `↓` or block focus).
- **Collapsible `Conflicted files` sidebar:** Reduce open sidebar width from `330px` to `240px` and add a collapse toggle button in the editor header (persisted in `useUi`). When collapsed, the editor header renders a compact file-switcher dropdown (`forecast.ts · 2 left ▾`) so users can switch files without reopening the drawer.

### 4. Auto-Advance, Leaf Draft Store & Dismissible Conflict Workspace
- **Pure types + leaf draft store (respecting `oxlint.config.ts` `STORE_PURITY` & `STORE_DIRECTION`):**
  - Move the pure conflict choice types (`EditorMode`, `HunkChoice`, `LineSelection`, `WholeDecision`, `NonConflictDecision`) down to `src/lib/conflictTypes.ts` and re-export them from `src/features/conflicts/conflictModel/types.ts` (matching the existing `Theme` / `AiActionScope` pattern in `architecture-rules-react.md` §1).
  - Add a transient leaf store `src/store/conflictDrafts.ts` (`leaves < ui < accounts < pulls < identities < repo`) keyed by `repoPath` holding `choices`, `nonConflictChoices`, `contextEdits`, `fileText`, `selected`, `mode`, `autoNext`, and `draftProgressByPath` (`{ resolved, total }` per path). Because it sits at the `leaves` tier with zero `@/features/*` imports:
    - `ConflictWorkspace` / `useConflictResolver` survive unmount cleanly when minimizing.
    - `WorkingInspector` (`features/changes`) can display `"draft saved (x/y)"` without any cross-feature import from `features/conflicts`.
    - `MinimizedConflictBanner` can display which files have preserved drafts.
    - `repoRefresh/worktreeScope.ts` (`followWorkingTree`) and `useUi.onRepoSwitched()` can reset drafts directly without breaking store direction.
- **Preserving in-flight AI resolve runs across minimize:**
  - Hoist active AI conflict resolution run state/controllers out of `<ConflictWorkspace />` (into a repo-scoped controller/hook mounted in `App.tsx` or a dedicated store/controller module) so clicking **Browse repo** while an AI resolve run is in flight or proposed **never calls `acpCancel` or drops `proposed` badges**. Switching repos or ending/aborting the conflict operation still cancels every active run via `stopAll()`.
- **Zustand UI routing (`src/store/ui/viewRouting.ts`) & store-owned transitions:**
  - Add transient `conflictMinimized: boolean` (default `false`), `pendingConflictFile: string | null`, `minimizeConflictWorkspace()`, `resumeConflictWorkspace(targetPath?: string)`, and `onConflictOperationStarted()` to `ViewRoutingSlice`.
  - Reset `conflictMinimized: false` and `pendingConflictFile: null` in `resetViewRouting()` (repo switch).
  - In `src/store/repoRefresh/worktreeScope.ts` (`followWorkingTree`, shared by full and worktree-scope refreshes — never a React `useEffect`), observe previous vs next `operation`:
    - `null → active` or `kind` changed: call `useUi.getState().onConflictOperationStarted()` (auto-opens the conflict workspace for new conflicts) and reset `useConflictDrafts` for the new operation.
    - `active → null`: reset `conflictMinimized: false`, clear `useConflictDrafts`, and cancel any lingering AI conflict runs.
- **View routing (`src/store/centerView.ts` + all callers):**
  - Extend `CenterViewInput` with `conflictMinimized: boolean`:
    `if (input.inConflict && !input.conflictMinimized) return "conflict";`
  - Update `centerViewInputOf` (called by `src/hooks/useCenterView.ts`, `src/store/guardedExits.ts`, and `src/components/chrome/useShortcuts.ts`) and subscribe to `conflictMinimized` in `useCenterView.ts`.
- **Persistent minimized banner & Changes / CommitComposer gating:**
  - In `src/App.tsx`, when `operation && layout !== "conflict"`, render `MinimizedConflictBanner` above the workspace grid showing operation kind, unresolved count, preserved draft summary, and primary **`Resume resolving (N) →`** (or **`Continue <op> →`** / **`Resume`** when `unresolved === 0`).
  - **Existing `unmerged`/`carry` spec compliance:** Hide `Abort` on `MinimizedConflictBanner` when `operation.kind === "unmerged"`; for all other kinds (`merge`, `rebase`, `cherry-pick`, `revert`, `carry`), clicking `Abort` opens `<AbortConfirm />` (preserving carry backup-stash confirmation copy) instead of calling `abortOperation` directly.
  - In `src/features/changes/WorkingInspector.tsx`, when `operation` is active and minimized, render `Resolve` on each conflicted row (with optional `draft saved (x/y)` from `useConflictDrafts`), `Open resolver →` in the `Conflicted` header, and disable `Discard all` (`discardAllGuardMessage` / `WorkingInspector` guard whenever `operation !== null || changes.conflicted.length > 0`).
  - In `src/features/changes/commit-modal/CommitComposer.tsx` and `commitComposerModel.ts`, when `operation` is active, disable commit/amend/agent-commit/draft actions and replace the commit bar with an amber conflict card + **`Resume conflict resolution →`** (or `Continue <operation> →` when `unresolved === 0`).
- **Auto-advance on stage:**
  - `autoNext` (default `true`, toggleable in the editor footer as `Auto-next file`). When staging via `Mark resolved & next` (or per-row `Ours`/`Theirs`), if `autoNext` is enabled and another unresolved file remains in `operation.files`, select the next unresolved file (wrapping around to the first unresolved file if staging the last one). Clicking any resolved file in the list still selects it to view `StagedResult` or unstage.

### 5. Size-Ceiling & Folder-Module Split Plan
Touched files and retirement plan (verified against `latest`):
- `ConflictEditor.tsx` (`364` lines) → split into `ConflictEditor.tsx` (~150 lines), `ConflictEditorHeader.tsx` (~130 lines), `ConflictEditorFooter.tsx` (~80 lines), `WholeFileCard.tsx` (~90 lines).
- Retire `SplitConflict.tsx` (`245` lines), `SplitPane.tsx` (`178` lines), and `outputBlocks.ts` (`79` lines) (updating `scripts/coverage-baseline.json` via `bun run coverage:update`) and replace with `src/features/conflicts/three-way/`:
  - `threeWayDiff.ts` (pure CRLF-normalizing 3-way Myers diff + block partitioning + `parseConflict` parity check)
  - `threeWayModel.ts` (pure height-aligned row builder, word-diff pairing, aggregate conflict/non-conflicting counters, EOL-preserving text assembly)
  - `ThreeWayConflict.tsx` (orchestrator, single shared vertical scroller + virtualizer, keyboard/nav state)
  - `ThreeWayPane.tsx` (Yours / Theirs read-only syntax + word-diff cells using `CodeTokens`)
  - `ThreeWayResultPane.tsx` (center editable Result cells supporting hunk + context edits)
  - `ThreeWayGutter.tsx` (viewport-scoped SVG connector ribbons + `»` / `«` / `×` action controls)
  - `BaseAncestorDrawer.tsx` (docked stage-1 ancestor viewer)
  - `index.ts` (barrel)
- `src/components/ui/CodeTokens.tsx` (~85 lines) extracted from `src/features/review/DiffLineText.tsx`.
- `src/lib/conflictTypes.ts` (~75 lines) + `src/store/conflictDrafts.ts` (~140 lines).
- `useConflictResolver.ts` (`337` lines) → consume `useConflictDrafts` and extract `conflictResolver/autoAdvance.ts`, keeping `useConflictResolver.ts` under 250 lines.
- `src-tauri/src/git/conflicts/content.rs` (`114` lines) → add `read_stage_blob` helper (stays ~190 lines; split into `stages.rs` if it approaches 240 lines).

## Risks / Trade-offs

- **[Risk] Large text files (thousands of lines) make naive O(N·M) LCS slow in JS and unvirtualized 3-column DOMs hang WebKit** → Mitigation: Use Myers O(N·D) line diff, memoize `buildThreeWayBlocks` + `wordDiff` per file snapshot, skip per-line word-diff marks above a line-count cap (e.g., 15,000 lines), and render all 3 columns inside a single `@tanstack/react-virtual` vertical scroller (`LINE_H = 20px`) with viewport-scoped SVG ribbons.
- **[Risk] Stage blobs (LF) vs worktree content (CRLF) or Git `merge-ort` / custom merge drivers diverging from JS 3-way diff** → Mitigation: Normalize `\r\n` → `\n` before diffing/reconciling and restore the worktree file's EOL on write; require full structural parity with `parseConflict(normalizedContent)` before enabling stage-backed non-conflicting blocks, falling back cleanly to marker-derived 3-column mode (with Base drawer still available) whenever external edits or boundary differences exist.
- **[Risk] 4× payload size on `conflict_file` (worktree + 3 stages, up to 32 MiB)** → Mitigation: Pre-check ODB headers before allocating blobs so oversized binaries fail in O(1); cap each stage at `MAX_WORKTREE_TEXT_BYTES` (8 MiB); document the bound in `docs/rules/architecture-rules-rust.md` §1a. Over SSH, `agent/protocol.rs` zlib-compresses frames above 64 KiB under its 256 MiB `MAX_FRAME` cap.
- **[Risk] Older remote `gitlane-agent` over SSH omits `base`/`ours`/`theirs` fields** → Mitigation: Use `z.string().nullable().default(null)` in `schemas/conflicts.ts` so omitted keys decode to `null` and gracefully degrade to marker-based 3-column mode (hiding `Apply non-conflicting`).
- **[Risk] Minimized conflict drafts or AI runs leaking across repo switches or finished operations** → Mitigation: Scope `useConflictDrafts` and hoisted AI conflict runs to `(repoPath, operationKind)` and reset/cancel both in `followWorkingTree` and `onRepoSwitched()` when switching repos, aborting, or finishing an operation.
