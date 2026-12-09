# Proposal

## Why

When a GitHub HTTPS repository authenticates via a GitLane keychain token, two bugs break the pull-requests experience:

1. **Stale legacy `gh` binding shadows the selected keychain token:** On a default GitHub HTTPS remote whose URL has no username, both the Remote access account picker and git transport (`fetch`/`pull`/`push`) resolve to the host's selected keychain token, yet `syncRepoAccount` can still populate `repoAccountRef` from a stale legacy `localStorage` `gh` binding — causing `prAccountRef()` to send that `gh` account instead of the selected keychain token.
2. **Rejected keychain tokens show a `gh auth login` error:** When a GitHub PR read or write runs with a `native` keychain token (`GH_TOKEN`) and GitHub rejects it (e.g. `401 Bad credentials`, expired/revoked token, or missing API/PR access), `GithubError::from_command_in` strips the provider context and renders `"GitHub account @<login> is not authenticated for <host>. Run 'gh auth login --hostname <host>' or refresh accounts."` — hiding the actual problem and pointing the user at `gh` instead of **Settings → Accounts**.

Jira issue: none.

Processes touched: **Frontend** (`src/store/accounts.ts`, `src/store/accounts/transportAuth.ts`) and **Rust backend** (`src-tauri/src/git/forge/domain.rs`, `src-tauri/src/git/forge/gh_provider.rs`). No IPC signature or Tauri command changes.

## What Changes

- Ensure PR account resolution (`syncRepoAccount` / `prAccountRef`) always follows the selected keychain token on a default GitHub HTTPS remote whose URL carries no username (matching `RemoteAccountPicker` and `transportAuthForRemote`), rather than letting a stale legacy `localStorage` `gh` binding override it.
- Update GitHub forge error classification (`GithubError::from_command_in` / `GhProvider`) so an authentication failure (or `gh auth refresh` scope failure) on a `native` keychain token produces an actionable keychain-token message naming `@<login>` and `<host>`, pointing the user to **Settings → Accounts** to update the token or **Repository → Remote access** to switch accounts — never telling them to run `gh auth login`.
- Follow the existing `missing_keychain_token` hint pattern in `src-tauri/src/git/forge/gh_provider.rs` and the existing remote-account resolution order in `src/store/accounts/transportAuth.ts` rather than introducing new error variants or IPC fields.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `accounts/transport`: Clarify that a default GitHub HTTPS remote with no URL username whose transport and picker resolve to a saved keychain token MUST also use that keychain token for pull requests, even when a stale legacy `gh` binding exists in `localStorage`.
- `forge/github`: Require authentication failures on a `native` GitHub keychain token (reads and writes) to report that the saved keychain token for `@<login>` on `<host>` was rejected and direct the user to **Settings → Accounts** / **Repository → Remote access**, without suggesting `gh auth login`.

## Non-goals

- Changing how SSH remotes or username-pinned `gh` HTTPS remotes resolve PR accounts.
- Changing how `gh` CLI tokens are stored, refreshed, or queried (`gh auth token`).
- Replacing `gh` with a direct GitHub REST/GraphQL client for GitHub PRs.
- Adding new Tauri commands, IPC types, or keychain storage schemas.

## Impact

- **Frontend:** `src/store/accounts.ts`, `src/store/accounts/transportAuth.ts`, and unit tests (`src/store/accounts/transportAuth.test.ts`, `src/store/providerToken.test.ts`).
- **Rust backend:** `src-tauri/src/git/forge/domain.rs`, `src-tauri/src/git/forge/gh_provider.rs`, and unit tests.
- **Secrets / Auth / IPC risk:** No secret material crosses IPC or enters JS/Zustand. Only the existing non-secret `GithubAccountRef` (`provider: "native"`, `host`, `accountId`, `login`) crosses IPC; tokens remain strictly in the OS keychain (`KeyringStore`) and child-process env (`GH_TOKEN` / `GH_ENTERPRISE_TOKEN`) with existing secret redaction intact.
