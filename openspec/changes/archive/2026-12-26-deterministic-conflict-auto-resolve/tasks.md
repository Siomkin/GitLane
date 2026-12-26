# Tasks

## 1. Rules
- [x] 1.1 Add the line scanner in `src/features/conflicts/auto-resolve/`: file eligibility by extension, strings, comments, Rust char literals and lifetimes, and rejection of files with multi-line or raw literals.
- [x] 1.2 Add the `same` / `reformat` rules in `autoRules.ts`, returning `{ regionIdx, rule, decision }[]`.
- [x] 1.3 For `reformat`, compare each conflict between lines both sides kept from the same ancestor line, and refuse when git's text there differs from a side's index stage.

## 2. Decisions
- [x] 2.1 Add `auto?: "same" | "reformat"` to the `whole` variant of `HunkChoice` in `conflictModel/types.ts`.
- [x] 2.2 Add `autoResolve(path)` and `undoAuto(path)` to `conflictResolver/useDecisionEditing.ts` and expose them from `useConflictResolver.ts`.
- [x] 2.3 Recheck automatic decisions against the rules when content is re-read and before staging.

## 3. UI
- [x] 3.1 Compute the qualifying and auto-resolved counts in `conflict-workspace/useThreeWayModel.ts` and pass them through `ConflictEditor.tsx`.
- [x] 3.2 Add the Auto-resolve and Undo auto-resolved buttons to `ConflictEditorHeader.tsx`, hidden at zero.
- [x] 3.3 Show the rule in the note on a resolved conflict in `three-way/ResultPane.tsx`.
- [x] 3.4 Add the strings to all seven locales in `src/lib/i18n/locales/`.

## 4. Tests & Docs
- [x] 4.1 Unit-test the scanner and rules with every example in the first two spec requirements, plus CRLF, regular expressions, block comments, Rust lifetimes and raw strings, and malformed markers.
- [x] 4.2 Test conflicts git trimmed, repeated lines, one-sided changes beside a conflict, and nested markers; fuzz against `git merge-file` in all three conflict styles.
- [x] 4.3 Test in `useConflictResolver.test.ts`: manual decisions kept, undo one, undo all, whole-file rewrite kept, and invalidation after a disk change.
- [x] 4.4 Mention the auto-resolve module in `docs/architecture/frontend.md`.

## 5. Verification
- [x] 5.1 Run `bun run build`, `bun run lint`, `bun run sizes`, `bun run cycles`, and `bun run test:coverage && bun run coverage`.
- [x] 5.2 In `bun run tauri dev`, open a scratch merge with `same`, `reformat` and ordinary conflicts. Check auto-resolve, both undo actions, all three views, light and dark themes, and staging.
