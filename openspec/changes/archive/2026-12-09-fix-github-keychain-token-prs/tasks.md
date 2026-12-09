# Tasks

## 1. Rust forge error classification for GitHub keychain tokens

- [x] 1.1 Share `NATIVE_PROVIDER` (`"native"`) between `src-tauri/src/git/forge/domain.rs` and `src-tauri/src/git/forge/gh_provider.rs`, and update `GithubError::from_command_in` so authentication failures (`401` / `Bad credentials` / `authentication` / `not logged in` / `gh auth login`) on a `native` keychain token populate `NotAuthenticated { hint: Some(...) }` naming `@<login>` and `<host>` and directing the user to Settings → Accounts or Repository → Remote access without mentioning `gh auth login`. Verify with `cargo test --manifest-path src-tauri/Cargo.toml forge::domain`.
- [x] 1.2 Handle missing-scope `gh` errors (`gh auth refresh` / `needs the ... scope`) on `provider == "native"` accounts in `GithubError::from_command_in` so they return a keychain-token `NotAuthenticated` hint naming `@<login>` and `<host>` and pointing to Settings → Accounts without mentioning `gh auth refresh` or `gh auth login`. Verify with `cargo test --manifest-path src-tauri/Cargo.toml forge::domain`.
- [x] 1.3 Add Rust unit tests in `src-tauri/src/git/forge/domain.rs` (and `gh_provider.rs` if applicable) covering: (a) rejected keychain token on `github.com` read, (b) rejected keychain token on `ghe.example.com` write, (c) missing-scope `gh auth refresh` error on a keychain token, (d) `gh` CLI account auth failure retaining `gh auth login` guidance, and (e) confirming no secret leaks. Verify with `cargo test --manifest-path src-tauri/Cargo.toml forge`.

## 2. Frontend PR account resolution for bare GitHub HTTPS remotes

- [x] 2.1 Update `syncRepoAccount` in `src/store/accounts.ts` so when the default remote is a bare GitHub HTTPS URL (no URL username) and a saved GitHub keychain token resolves for that host (`pickProviderTokenForHost`), a stale legacy `localStorage` `gh` binding (`storedDefault`) is ignored and `repoAccountRef` stays `null` so `prAccountRef()` resolves to the selected keychain token. Preserve explicit URL-username `gh` bindings and SSH remote stored `gh` bindings. Verify with `bunx vitest run src/store/accounts/transportAuth.test.ts src/store/providerToken.test.ts`.
- [x] 2.2 Add frontend unit tests in `src/store/accounts/transportAuth.test.ts` covering: (a) bare GitHub HTTPS remote with a stale legacy `localStorage` `gh` binding and a saved keychain token resolves `prAccountRef()` to the selected keychain token, (b) explicit URL-username GitHub HTTPS remote still resolves `prAccountRef()` to the `gh` account even when a keychain token exists, and (c) SSH remote keeps its stored `gh` PR binding when a keychain token exists. Verify with `bunx vitest run src/store/accounts/transportAuth.test.ts`.

## 3. Verification

- [x] 3.1 Run frontend verification gates in `GitLane/`: `bun check`, `bun run lint`, `bun run test`, `bun run build`, and `bun run sizes`, confirming all pass cleanly.
- [x] 3.2 Run Rust verification gates in `GitLane/src-tauri/`: `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, and `cargo test`, confirming all pass cleanly.
