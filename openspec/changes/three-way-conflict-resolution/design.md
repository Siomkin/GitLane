# Design

## Context

See [proposal.md](proposal.md) for motivation and [specs/conflicts/resolution/spec.md](specs/conflicts/resolution/spec.md) for behavioral requirements.

Currently:
- `src-tauri/src/git/conflicts/content.rs` (`conflict_file`) only reads the worktree file containing Git's conflict markers (`<<<<<<< / ======= / >>>>>>>`). Because Git has already auto-merged non-conflicting hunks into the worktree context, the frontend cannot distinguish one-sided non-conflicting changes from unchanged context or inspect stage 1 (`Base`) unless the user enabled `merge.conflictStyle=diff3`.
- `src/features/conflicts/useConflictResolver.ts` defaults editor mode to `"inline"`, renders a 2-over-1 layout in `SplitConflict.tsx` (`383` lines) with three unsynced scroll containers, uses a minimal JS-only tokenizer (`conflictModel/tokenize.ts`) without word-level diff highlights, limits editing to boxed per-hunk `<textarea>` cards (`OutputHunk.tsx`), and keeps `selected` pinned on the just-staged file after staging.
- `src/store/centerView.ts` hard-gates `if (input.inConflict) return "conflict"`, preventing the user from inspecting the commit graph, commit diffs, or working tree while an operation is in progress.

## Goals / Non-Goals

**Goals:**
- Supply `base` (stage 1), `ours` (stage 2), and `theirs` (stage 3) blobs from `libgit2` in `conflict_file` with strict parity on path validation, symlink/special-mode refusal, 8 MiB size cap, UTF-8/NUL checks, and backward-compatible remote-agent fallback.
- Deliver an IDEA-style 3-column merge view (`Yours | Result | Theirs`) as the default conflict mode, with synchronized scrolling, boundary connector gutters (`»` / `«` / `×`), one-click **Apply non-conflicting**, `All Left` / `All Right`, toggleable **Base** ancestor strip, word-level diff highlighting, and direct editing in `Result` (both conflict hunks and surrounding lines).
- Auto-advance to the next unresolved file on stage (with opt-out toggle) and allow collapsing the `Conflicted files` sidebar into a compact header switcher.
- Allow minimizing/re-entering `ConflictWorkspace` (`Browse repo` / `Resume resolving`) without losing unsaved per-file conflict drafts.
- Keep all Rust and React files comfortably under the `bun run sizes` ceiling (<= 250 lines target; hard limit 400).

**Non-Goals:**
- No new Tauri plugins, Cargo crates, or npm/bun dependencies (checked against `docs/tauri-plugin-decisions.md`; everything builds on existing `git2`, `wordDiff.ts`, `highlight.ts`, and pure TypeScript line-diffing).
- No changes to write engines: all writes (`resolve_conflict_file`, `accept_conflict_side`, `mark_conflict_resolved`, `reconflict_file`, `continue/abort/skip`) stay on real `git` CLI in `src-tauri/src/git/write/conflict_resolution.rs`.
- No changes to `InlineConflict.tsx` behavior beyond remaining available via the `3-Way | Inline` mode switcher and sharing hunk decisions.
- No changes to AI conflict resolution orchestration (`features/conflicts/ai-resolve/`); AI proposals continue landing into `Result` as hunk choices or whole-file overrides.

## Decisions

### 1. Engine Choice & 4-Layer IPC Contract
- **Read engine:** `libgit2` via `src-tauri/src/git/conflicts/content.rs` (async `blocking(move || ...)` command, opening and dropping `git2::Repository` inside the closure).
- **Write engine:** Unchanged `git` CLI via `src-tauri/src/git/write/conflict_resolution.rs`.
- **IPC extension (no new command needed):** Extend `ConflictFileContent` rather than introducing a second IPC round-trip (which would also double SSH latency on remote repos):
  1. **Rust impl:** `src-tauri/src/git/conflicts/content.rs` — when `stage == ConflictStage::Unmerged`, capture the matching `git2::IndexConflict` entry (`ancestor`, `our`, `their`) while verifying the path is conflicted, then read each present blob via `repo.find_blob(entry.id)` under the same `MAX_WORKTREE_TEXT_BYTES` (8 MiB), special-mode (`120000`/`160000`), NUL-byte, and UTF-8 guards. If `our` or `their` is binary/special/oversized, return `binary: true` (and `too_large: true` when over cap) so the UI routes to the whole-file picker. If `ancestor` is absent (add/add conflict), set `base: None`. When `stage == ConflictStage::Resolved`, leave `base`, `ours`, `theirs` as `None`.
  2. **Command + handler + remote dispatch:** `commands/conflicts.rs::conflict_file`, `src-tauri/src/lib.rs`, and `src-tauri/src/agent/dispatch.rs` (`REMOTE_COMMANDS`) already register `conflict_file` with identical parameters `(path, file, resolved)` — verify with `cargo test` registration tests.
  3. **Serde camelCase types:** `src-tauri/src/git/types/conflicts.rs` adds `#[serde(default)] pub base: Option<String>`, `pub ours: Option<String>`, `pub theirs: Option<String>` on `ConflictFileContent`.
  4. **TS API & Zod schema:** `src/lib/api/git/types/conflicts.ts` and `src/lib/api/schemas/conflicts.ts` add `base?: string | null`, `ours?: string | null`, `theirs?: string | null` (normalized to `string | null` in `conflictsApi.conflictFile` or accepted as optional-nullable) so older remote `gitlane-agent` versions that omit the new keys remain valid and degrade gracefully to marker-based mode.

*Alternative considered:* Adding a separate `conflict_stages` command. Rejected because it requires two IPC calls per file selection (two SSH round-trips on remote repos), risks index/worktree skew between the two reads, and adds unnecessary command surface.

### 2. Three-Way Block Model & External-Edit Reconciliation
- Build a pure TypeScript module `src/features/conflicts/three-way/threeWayDiff.ts` that runs a line-level Myers/patience LCS diff of `base → ours` and `base → theirs`, then partitions the file into ordered blocks:
  - `context`: unchanged on both sides.
  - `left-only` (non-conflicting): changed only in `ours` relative to `base`.
  - `right-only` (non-conflicting): changed only in `theirs` relative to `base`.
  - `both-same` (auto-convergent non-conflicting): both sides made the exact same edit relative to `base`.
  - `conflict`: overlapping or divergent edits from `ours` and `theirs`.
- **Add/add conflicts (`base === null`, `ours !== null`, `theirs !== null`):** Treat `base` as `""`; identical files yield `context`, differing regions yield `conflict` hunks (and the Base drawer displays "No common ancestor").
- **Fallback / external worktree edits:**
  - If stage blobs are absent (older remote agent) or the worktree file was already manually edited on disk so its conflict hunks diverge from the stage-derived merge (or all markers were already removed externally), fall back cleanly to the marker-derived model (`parseConflict(content)`) so external worktree edits are never silently ignored or overwritten.
  - Retain GL-180's pre-stage `revalidate(target)` disk check and fingerprint verification before calling `resolve_conflict_file`.
- **Non-conflicting resolution state:**
  - On open, non-conflicting blocks (`left-only`, `right-only`) start pending (clearly tinted and counted in `Apply non-conflicting (N)`), matching IDEA's explicit review-and-apply model. Clicking **Apply non-conflicting** applies all pending `left-only` and `right-only` blocks into `Result` in one action without touching `conflict` blocks. Each non-conflicting block also has its own gutter `»`/`«` (apply) and `×` (ignore) buttons.
  - A file is ready to stage once all `conflict` blocks are resolved (and any remaining unapplied non-conflicting blocks are either explicitly applied/ignored — or prompted/auto-resolved only when the user chooses, keeping the rule simple and explicit: every pending block has a clear state, and clicking **Apply non-conflicting** clears all non-conflicting blocks in one click).

*Alternative considered:* Pre-applying all non-conflicting hunks on open. Rejected because issue #761 specifically highlights IDEA's explicit **Apply All Non-Conflicting Changes** button so users can see what each branch changed outside conflicts before collapsing them in one click.

### 3. Synchronized 3-Column UI, Word Diffs & Full Result Editing
- **Default mode:** Change initial `EditorMode` in `useConflictResolver` from `"inline"` to `"three-way"` (replacing `"split"`, while preserving `"inline"` as the narrow-window fallback in the `3-Way | Inline` segmented control).
- **Layout:** 5-track CSS grid: `minmax(0, 1fr) 34px minmax(0, 1.08fr) 34px minmax(0, 1fr)` (`Yours | Left Gutter | Result | Right Gutter | Theirs`).
  - Rows within each block are padded to equal visual heights across the 3 columns (`alignedRows` derived in `threeWayModel.ts`) so paired lines align horizontally and vertical scroll stays 1:1 synchronized via a lightweight scroll-sync hook (`useSyncedScroll.ts`) with re-entrancy guard.
  - The two `34px` connector gutters paint crisp SVG cubic-Bézier ribbons connecting each block's vertical span on `Yours`/`Theirs` to its span in `Result`, with floating `»` / `«` and `×` micro-buttons centered on each active block.
- **Word-level diff & syntax highlighting:** Reuse `wordDiff()` from `src/lib/wordDiff.ts` and `Tokens` / `highlight()` from `src/features/review/DiffBody.tsx` + `src/lib/highlight.ts` (detecting language via `languageForPath(file.path)`). Pair each changed line on `Yours`/`Theirs` against its corresponding `Base` line (or against the opposite side when `Base` is empty/divergent) to compute `CharRange[]` word marks.
- **Direct Result editing (hunks + context):**
  - Inside `Result`, each conflict/block can be edited directly via a syntax-highlighted transparent-textarea editor (reusing the metrics pattern from `FileEditor.tsx` / `OutputHunk.tsx`), AND context blocks become editable on click/focus (or via a unified editable Result layer keyed to block anchors so editing a surrounding import or helper line stays bound to the file's merged text without breaking per-hunk `Undo` on untouched conflicts).
  - Specifically, store per-block overrides in the resolver (`hunkChoices` for conflict/non-conflicting blocks + `contextEdits: Record<number, string[]>` for edited context blocks), so editing a context line above Conflict 1 preserves per-hunk `Undo` and `All Left` / `All Right` on every conflict block, and `buildResolved` assembles all blocks (including edited context lines) cleanly.
- **Optional Base Ancestor Strip:** Toggled by the `Base` button in the editor header; renders a compact docked drawer below the 3 columns showing the stage-1 ancestor lines for the currently focused conflict block (updating as the user navigates conflicts with `↑` / `↓` or clicks a conflict block).
- **Collapsible `Conflicted files` sidebar:** Reduce open sidebar width from `330px` to `240px` and add a collapse toggle button in the editor header (persisted in `useUi` or local workspace state). When collapsed, the editor header renders a compact file-switcher dropdown (`forecast.ts · 2 left ▾`) so users can switch files without reopening the drawer.

### 4. Auto-Advance & Dismissible Conflict Workspace (`useUi` + `centerView.ts`)
- **Zustand store changes (`useUi` — `src/store/ui/viewRouting.ts`):**
  - Add transient `conflictMinimized: boolean` (default `false`) with actions `minimizeConflictWorkspace()`, `resumeConflictWorkspace(targetPath?: string)`, and `pendingConflictFile: string | null` (optional target path when clicking `Resolve` on a specific file in `WorkingInspector`).
  - Reset `conflictMinimized: false` in `resetViewRouting()` (repo switch) and automatically whenever a *new* conflict operation starts (operation transitions from `null` → active, or operation `kind` changes), so future conflicts always open the resolver automatically.
- **View routing (`src/store/centerView.ts` + `src/hooks/useCenterView.ts`):**
  - Extend `CenterViewInput` with `conflictMinimized: boolean`:
    `if (input.inConflict && !input.conflictMinimized) return "conflict";`
- **Preserving unsaved conflict drafts while minimized:**
  - Because switching `CenterWorkspace` away from `"conflict"` unmounts `<ConflictWorkspace />`, move the transient per-repo draft maps (`choices`, `contextEdits`, `fileText`, `selected`, `mode`, `autoNext`, `sidebarCollapsed`) into a tiny dedicated transient conflict-draft slice/holder (e.g. a small module-level store or transient fields on `useUi` reset on repo switch / operation end) consumed by `useConflictResolver`. That way clicking **Browse repo** → inspecting commits → clicking **Resume resolving** restores every unsaved hunk decision and inline edit instantaneously, and `WorkingInspector` can even display `"draft saved"` hints.
- **Persistent minimized banner & Changes re-entry:**
  - In `src/App.tsx`, when `operation && layout !== "conflict"`, render a compact `MinimizedConflictBanner` above the workspace grid showing operation kind, unresolved count, `Abort`, and primary accent **`Resume resolving (N) →`**.
  - In `src/features/changes/WorkingInspector.tsx`, when `operation` is active and minimized, render a `Resolve` button on each conflicted row (and `Open resolver →` in the `Conflicted` section header) that calls `resumeConflictWorkspace(file.path)`, and replace/gate the commit action with `Resume conflict resolution →` while unresolved conflicts remain.
- **Auto-advance on stage:**
  - Add `autoNext` (default `true`, toggleable in the editor footer as `Auto-next file`). When a file is staged via `Mark resolved & next` (or per-row `Ours`/`Theirs`), if `autoNext` is enabled and another unresolved file remains in `operation.files`, select the next unresolved file (wrapping around to the first unresolved file if staging the last one). Clicking any resolved file in the list still selects it to view `StagedResult` or unstage.

### 5. Size-Ceiling & Folder-Module Split Plan
Touched files currently near the 400-line ceiling:
- `ConflictEditor.tsx` (`364` lines) → split into `ConflictEditor.tsx` (~150 lines), `ConflictEditorHeader.tsx` (~130 lines), `ConflictEditorFooter.tsx` (~80 lines), `WholeFileCard.tsx` (~90 lines).
- `SplitConflict.tsx` (`383` lines) → retire and replace with `src/features/conflicts/three-way/`:
  - `threeWayDiff.ts` (pure 3-way LCS + block partitioning)
  - `threeWayModel.ts` (pure aligned row builder, word-diff pairing, aggregate state)
  - `useSyncedScroll.ts` (3-pane vertical + horizontal scroll sync hook)
  - `ThreeWayConflict.tsx` (orchestrator + keyboard/nav state)
  - `ThreeWayPane.tsx` (Yours / Theirs read-only syntax + word-diff pane)
  - `ThreeWayResultPane.tsx` (center editable Result pane supporting hunk + context edits)
  - `ThreeWayGutter.tsx` (SVG connector ribbons + `»` / `«` / `×` action controls)
  - `BaseAncestorDrawer.tsx` (docked stage-1 ancestor viewer)
  - `index.ts` (barrel)
- `useConflictResolver.ts` (`337` lines) → extract draft cache/state and auto-advance transition into `conflictResolver/useConflictDrafts.ts` and `conflictResolver/autoAdvance.ts`, keeping `useConflictResolver.ts` under 260 lines.
- `src-tauri/src/git/conflicts/content.rs` (`114` lines) → add `read_conflict_stages` helper (stays ~190 lines; split into `stages.rs` if it approaches 240 lines).

## Risks / Trade-offs

- **[Risk] Large text files (thousands of lines) make naive O(N·M) LCS slow in JS** → Mitigation: Use Myers O(N·D) line diff (or cap/chunk large files cleanly) and memoize `buildThreeWayBlocks` + `wordDiff` per file content snapshot; `MAX_WORKTREE_TEXT_BYTES` (8 MiB) already bounds worst-case input, and files over a line-count threshold (e.g., 15,000 lines) can skip per-line word-diff marks just like `wordDiff.ts`'s `MAX_TOKENS = 400` guard.
- **[Risk] External editor edits on disk conflict with stage-derived 3-way blocks** → Mitigation: Compare the worktree file's conflict regions against the stage-derived merge on load and before staging (`stagePlanFor` + GL-180 `revalidate`). When the worktree file has external edits outside Git's generated markers, fall back to the marker-based model and keep stage-1 `Base` available as reference without silently discarding external worktree changes.
- **[Risk] Scroll sync jitter between 3 panes with variable-height editable Result blocks** → Mitigation: Align every block across all 3 columns using explicit row heights (matching `LINE_H = 22px`) and padding rows so vertical pixel offsets match 1:1; guard `onScroll` handlers with a single `requestAnimationFrame` lock to prevent feedback loops.
- **[Risk] Older remote `gitlane-agent` over SSH omits `base`/`ours`/`theirs` fields** → Mitigation: Keep the new fields optional-nullable in the Zod schema (`z.string().nullable().optional()`) and gracefully degrade to marker-based 3-column mode (with `Apply non-conflicting` hidden when stage data is unavailable).
- **[Risk] Minimized conflict drafts leaking across repo switches or finished operations** → Mitigation: Key transient drafts by `repoPath` and clear both `conflictMinimized` and drafts when switching repos, aborting, or finishing an operation (`operation` becomes `null`).
