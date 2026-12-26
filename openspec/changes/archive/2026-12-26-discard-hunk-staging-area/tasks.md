# Tasks

## 1. Rust and IPC

- [x] 1.1 Add `discard_hunk` and its command, handler and dispatch entry.
- [x] 1.2 Test: only that hunk is restored, staged content stays, stale and new-file hunks are refused.
- [x] 1.3 Add the API wrapper and store action.

## 2. UI

- [x] 2.1 Add "Discard hunk" to unstaged hunk headers, with a confirmation.
- [x] 2.2 Add the strings in all seven locales.
- [x] 2.3 Test: offered only on unstaged hunks, and nothing runs before confirming.

## 3. Checks

- [x] 3.1 Run `bun run build`, lint, sizes, cycles, coverage, and the Rust fmt, clippy and tests.
- [x] 3.2 Discard a hunk in the running app.
