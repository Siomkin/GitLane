# Tasks

## 1. Rust & IPC stage reads

- [x] 1.1 Return optional `base` / `ours` / `theirs` from `conflict_file` (`git/conflicts/content.rs`, `git/types/conflicts.rs`), checking special modes and ODB header sizes before reading a blob; update the bounds table in `docs/rules/architecture-rules-rust.md`; cover text, add/add, unusable base, unusable side and resolved reads in `git/conflicts/tests/stages.rs`; verify `cargo test conflicts`
- [x] 1.2 Extend `ConflictFileContent` and its Zod schema (`null` when an older agent omits the fields); verify `bun check`

## 2. Block model

- [x] 2.1 `three-way/lineDiff.ts` and `mergeBlocks.ts`: one-side changes and ancestor lines from Git's worktree text and the stages, tested against real `git merge-file` output, CRLF, external edits, add/add and missing stages
- [x] 2.2 `three-way/blockEdits.ts` and `conflictModel/`: apply / ignore / typed blocks, EOL-preserving assembly
- [x] 2.3 `three-way/layout.ts` and `wordMarks.ts`: aligned rows and word marks, with tests
- [x] 2.4 `conflictWorkspaceModel.ts`: pending gate, stale-edit check, next file, draft progress; `ai-resolve/landProposal.ts` targets Three-way

## 3. Three-way editor

- [x] 3.1 Extract `src/components/ui/CodeTokens.tsx`; split `ConflictEditor.tsx` into header, footer and whole-file card; add the toolbar actions, conflict navigation, collapsible list with file switcher, and Auto-next
- [x] 3.2 Build `three-way/` (`ThreeWayConflict`, `SidePane`, `ResultPane`, `Gutter`, `BaseDrawer`) in one virtualized scroller
- [x] 3.3 Make Three-way the default mode and open the next unresolved file after staging
- [x] 3.4 Keep Side by side on the shared decisions (`useSplitModel.ts`), and add `ConflictViewMenu.tsx` with a persisted choice

## 4. Browse and resume

- [x] 4.1 `conflictMinimized` / `conflictTarget` in `viewRouting.ts`, reset on operation end and repository switch; `centerView.ts` honours it
- [x] 4.2 Keep `ConflictWorkspace` mounted in `App.tsx`, minimized to its banner with Browse repo / Resume resolving
- [x] 4.3 Changes: Resolve per conflicted file, commit gate, Discard all refused while an operation is open

## 5. Localization

- [x] 5.1 Add the new copy to all 7 locales; verify `bunx vitest run src/lib/i18n`

## 6. Verification

- [x] 6.1 `bun check`, `lint`, `test`, `sizes`, `cycles`, `test:coverage` + `coverage`, `build`
- [x] 6.2 `cargo fmt --check`, both clippy feature sets, `cargo test`, and the agent-only library tests
- [x] 6.3 Exercise the flow in a debug build of the app against a disposable repository: pending gate, Apply non-conflicting, Base, a typed context line, Mark resolved & next, Browse repo → Resume with drafts intact, a stash conflict's banner, and Commit merge
