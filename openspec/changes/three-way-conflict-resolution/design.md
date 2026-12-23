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
- No changes to `InlineConflict.tsx` rendering behavior beyond remaining available via the view menu and sharing conflict hunk decisions.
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

### 2. Block Model: Git's Worktree Text Is the Authority
- **Why not our own diff3:** A JavaScript diff3 cuts hunks differently from `merge-ort` (which trims lines both sides share), from histogram diffs, and from custom merge drivers. Requiring it to match `parseConflict(content)` hunk for hunk would switch the three-way features off in ordinary merges. So GitLane never re-runs the merge.
- **How one-side changes are found (`three-way/mergeBlocks.ts`):** `parseConflict(content)` says where the conflicts are, and its context regions are Git's own auto-merge. Then:
  - Diff the `ours` stage against the worktree text with every conflict taken as ours. What differs is what only **Theirs** changed (`right`).
  - Diff the `theirs` stage against the worktree text with every conflict taken as theirs. What differs is what only **Yours** changed (`left`).
  - A run that differs from both stages was edited outside the merge. It is nobody's pending change and stays context, exactly as on disk.
  - Conflicts keep their `parseConflict` `regionIdx` and `hunkFingerprint`, so `choices` is shared by Three-way, Inline, `ai-resolve` and GL-180 without any mapping.
- **Fallback:** Without stages (older remote agent), when a difference reaches into a conflict, or when the diff gives up (2,000 edits), the file opens with marker-derived context and conflicts and no pending changes.
- **Ancestor lines:** A conflict's Base comes from its diff3 marker section when there is one, otherwise from locating the conflict in stage 1.
- **Line endings:** Lines are compared without a trailing `\r`. Git's own lines are written back untouched, so a file with mixed endings is not rewritten; only lines the user typed or an ignored change restored take the file's ending. An empty result stays `""`.
- **Block edits (`three-way/blockEdits.ts`):** `apply`, `ignore`, or typed lines per non-conflict block, stored with the exact worktree text they were made against. Another text on disk drops them.
- **Staging gate:** In Three-way, a file is ready when every conflict is decided and no one-side change is pending. In Inline there is no gate: it shows, and stages, Git's merge of those changes, together with any lines typed in Three-way.
- **What `×` means:** On a one-side change it ignores the change and keeps the ancestor's lines. On a conflict it ignores that side, which decides the conflict for the other one.
- **All Left / All Right:** Decide every undecided conflict for that side and apply that side's pending changes. The other side's changes stay pending, and earlier decisions are kept.
- **Staleness (GL-180):** `stagePlanFor` skips a file whose block edits were made against another text whenever lines were typed or conflicts remain, so an external edit is never overwritten.
- **AI proposals:** `landProposal` lands an aligned hunk as a side (`ours`/`theirs`/`both`) or as typed text, applies the pending one-side changes (the agent worked from Git's merged text), and leaves Inline for Three-way, since Inline has no Result to review.
- **Line ticks:** Side by side stores a partial pick as a `lines` choice in the same `choices` map. A pick that amounts to a whole side is stored as that side and an empty one as undecided, so every view names a resolution the same way. Like Inline, Side by side shows and stages Git's merge of the one-side changes.

### 3. Virtualized Single-Scroller 3-Column UI, Word Diffs & Full Result Editing
- **Default mode:** Change the initial `EditorMode` in `useConflictResolver` from `"inline"` to `"three-way"`, keeping `"split"` and `"inline"`. A dropdown in the editor header names all three with the current one ticked, and the last pick is persisted (`conflictView` in `useUi`).
- **Single shared vertical scroller + virtualization (preserving `#802`):**
  - Layout uses a 5-track CSS grid: `minmax(0, 1fr) 34px minmax(0, 1.08fr) 34px minmax(0, 1fr)` (`Yours | Left Gutter | Result | Right Gutter | Theirs`).
  - `layout.ts` derives height-aligned rows (fixed `LINE_H = 20px`) by padding shorter columns within each block — including dynamically matching `Result`'s live line count when `Both` or manual edits grow a block.
  - Because all three columns share identical vertical pixel coordinates per row, mount them inside **one shared vertical scroll container** driven by a single `@tanstack/react-virtual` virtualizer (`useVirtualRows`), with independent horizontal scroll per code column. This eliminates `useSyncedScroll.ts` completely (zero WebKit momentum/rubber-band jitter, zero feedback loops, and O(viewport) DOM nodes even on 20,000-line files).
  - The two `34px` connector gutters paint SVG connector ribbons **only for blocks intersecting the visible viewport range**, with `»` / `«` and `×` action controls anchored to each visible active block.
- **Word-level diff & syntax highlighting (clean layer boundary):**
  - Extract the `Tokens` renderer from `src/features/review/DiffLineText.tsx` into `src/components/ui/CodeTokens.tsx` (domain-free; imports only `@/lib/highlight`, `@/lib/wordDiff` types, and `@/hooks/useResolvedTheme`, permitted by `UI_PURITY` in `oxlint.config.ts`) and reuse it in both `DiffLineText.tsx` and `three-way/SidePane.tsx` (avoiding cross-feature `conflicts → review` imports).
  - Pair each changed line on `Yours`/`Theirs` against its corresponding `Base` line (or against the opposite side when `Base` is empty/divergent) using `wordDiff()` from `src/lib/wordDiff.ts`, passing `languageForPath(file.path)` to `highlight()` (`src/lib/highlight/index.ts`).
- **Direct Result editing:** Every block in Result is a transparent `<textarea>` over highlighted rows (the `FileEditor.tsx` technique). Typing in a conflict records a custom resolution; typing elsewhere records a block edit with its own Undo. Until something is decided, a block shows the ancestor's lines; a pure addition shows a placeholder with **Apply** instead.
- **Optional Base Ancestor Strip:** Toggled by the `Base` button in the editor header; renders a compact docked drawer below the 3 columns showing the ancestor lines, with their stage-1 line numbers, for the currently focused conflict (updating on conflict nav `↑` / `↓` or block focus).
- **Collapsible `Conflicted files` sidebar:** Reduce open sidebar width from `330px` to `240px` and add a collapse toggle button in the editor header (persisted in `useUi`). When collapsed, the editor header renders a compact file-switcher dropdown with the unresolved count so users can switch files without reopening the drawer.

### 4. Auto-Advance & Dismissible Conflict Workspace
- **Keep the workspace mounted instead of hoisting its state:** `App.tsx` mounts `ConflictWorkspace` above the workspace grid for as long as an operation lasts, keyed by repository and operation kind. Minimized, it renders only its banner and hides its body. Drafts, the selected file, the editor mode and AI runs simply stay where they are, with no draft store and no run controller to keep in step. Ending the operation or switching repository unmounts it, which clears the drafts and cancels the runs as before.
- **UI routing (`src/store/ui/viewRouting.ts`):**
  - `conflictMinimized: { kind, drafts } | null` records which operation kind was minimized and each file's draft progress at that moment, which is all Changes needs for "draft saved (x/y)".
  - `centerViewInputOf` reports a conflict only when `conflictMinimized.kind` differs from the active operation's kind, so a different operation opens by itself.
  - `resumeConflict(path?)` clears it and sets `conflictTarget`, which the resolver follows to open a requested file.
  - `followWorkingTree` calls `onOperationEnded()` when no operation is left, and `resetViewRouting()` clears both on a repository switch.
- **One banner:** `ConflictBanner` gains **Browse repo** and, minimized, **Resume resolving (N)**. Abort, Skip and Continue keep their existing rules, so `unmerged` conflicts still show none of them and Abort still confirms.
- **Changes while an operation is open:** `ConflictedSection` lists **Resolve** per file and **Open resolver**; `ConflictCommitGate` replaces the commit composer; `discardAllGuardMessage` refuses Discard all, because a hard reset would silently drop the merge. Without an operation GitLane can drive (`git am`, `bisect`), the read-only list stays.
- **Auto-advance:** `conflictAutoNext` (persisted, default on) selects the next unresolved file, wrapping around, after the open file is staged. Accepting a side from another file's row does not move the user.

### 5. File Layout
- `ConflictEditor.tsx` splits into `ConflictEditor.tsx`, `ConflictEditorHeader.tsx`, `ConflictEditorFooter.tsx` and `WholeFileConflict.tsx`.
- `SplitConflict.tsx`, `SplitPane.tsx`, `OutputHunk.tsx`, `outputBlocks.ts` and `conflictModel/lineEditor.ts` stay as Side by side, connected by `conflict-workspace/useSplitModel.ts`. `ConflictViewMenu.tsx` picks the view. The new view lives in `three-way/`: `lineDiff.ts` (Myers), `mergeBlocks.ts`, `blockEdits.ts`, `layout.ts`, `wordMarks.ts` (pure), and `ThreeWayConflict.tsx`, `SidePane.tsx`, `ResultPane.tsx`, `Gutter.tsx`, `BaseDrawer.tsx`.
- `conflict-workspace/useThreeWayModel.ts` connects that layout to the resolver.

## Risks / Trade-offs

- **[Risk] Large text files (thousands of lines) make naive O(N·M) LCS slow in JS and unvirtualized 3-column DOMs hang WebKit** → Mitigation: Use Myers O(N·D) line diff, give up past 2,000 edits, memoize blocks per loaded file, compute word marks only for visible lines, and render all 3 columns inside a single `@tanstack/react-virtual` vertical scroller (`LINE_H = 20px`) with viewport-scoped SVG ribbons.
- **[Risk] Stage blobs (LF) vs worktree content (CRLF), or a merge driver GitLane doesn't know** → Mitigation: compare lines without `\r`, and read the merge result from Git's own worktree text rather than recomputing it.
- **[Risk] 4× payload size on `conflict_file` (worktree + 3 stages, up to 32 MiB)** → Mitigation: Pre-check ODB headers before allocating blobs so oversized binaries fail in O(1); cap each stage at `MAX_WORKTREE_TEXT_BYTES` (8 MiB); document the bound in `docs/rules/architecture-rules-rust.md` §1a. Over SSH, `agent/protocol.rs` zlib-compresses frames above 64 KiB under its 256 MiB `MAX_FRAME` cap.
- **[Risk] Older remote `gitlane-agent` over SSH omits `base`/`ours`/`theirs` fields** → Mitigation: Use `z.string().nullable().default(null)` in `schemas/conflicts.ts` so omitted keys decode to `null` and gracefully degrade to marker-based 3-column mode (hiding `Apply non-conflicting`).
- **[Risk] Minimized drafts leaking across repositories or operations** → Mitigation: the workspace is keyed by repository and operation kind, so it remounts empty.
- **[Trade-off] "Draft saved (x/y)" in Changes is a snapshot** taken when the user leaves the workspace. Drafts can't change while it is hidden, except when an AI answer lands; the count then catches up on the next visit.
