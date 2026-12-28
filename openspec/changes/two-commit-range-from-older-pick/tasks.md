# Tasks

## 1. Range endpoints

- [x] 1.1 Return the older pick as `base` from `rangeEndpoints` (`src/store/selection/range.ts`), delete `emptyTreeOid`, and update the comments that describe the old start point
- [x] 1.2 Update the tests that expected the parent or the empty tree: `range.test.ts`, `selection.test.ts`, `rangeSelection.test.ts`, `useShortcuts.test.tsx` and `repo/selection/selection.test.ts`

## 2. Rust cleanup

- [ ] 2.1 Remove the empty-tree handling from `range.rs`, `compare.rs` and any other range read, with `tests/range_from_root.rs`; run `cargo clippy`, `cargo fmt --check` and `cargo test`

## 3. Checks

- [x] 3.1 Run `bun run build`, `bun run lint`, `bun run sizes`, `bun run cycles` and `bun run test:coverage && bun run coverage`
- [ ] 3.2 In `bun run tauri dev`, on a scratch repository: select two commits with a gap, two neighbours, the first commit and a later one, and two branch tips; swap direction, open "Review all", and switch to Merged. Verify the files match `git diff <older> <newer>`
