# Tasks

## 1. Checks read

- [x] 1.1 Implement `pr_checks` for Gitea and Forgejo (`src-tauri/src/git/forge/gitea/checks.rs`) with tests for state mapping, paging, no statuses and a refused read

## 2. Checks

- [x] 2.1 Run `cargo clippy`, `cargo fmt --check`, `cargo test` and `bun run sizes`
- [x] 2.2 In a debug build, open a Gitea pull request with a finished Actions run and verify that the Checks tab and the toolbar dot match the server
