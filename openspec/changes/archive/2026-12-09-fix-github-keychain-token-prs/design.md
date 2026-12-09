# Design

## Context

See `proposal.md` for motivation and `specs/` for behavioral requirements.

Engine & ownership:
- **Backend:** `forge::context()` GitHub provider (`src-tauri/src/git/forge/gh_provider.rs`, `src-tauri/src/git/forge/domain.rs`). No libgit2 or git-CLI transport changes.
- **Frontend:** `useAccounts` Zustand store (`src/store/accounts.ts`, `src/store/accountBindings.ts`, and `src/store/accounts/transportAuth.ts`), plus the PR sidebar error panel (`src/features/pull-requests/LeftPanel.tsx` and `src/lib/i18n/locales/{en,zh-CN}/pulls.json`).
- **IPC:** No new or modified Tauri commands or serde types. `GithubAccountRef` already carries `provider: "native"`, `host`, `accountId`, and `login`.
- **Dependencies:** No new crates, JS packages, or Tauri plugins (`docs/tauri-plugin-decisions.md` unaffected).
- **File size ceilings:** Extracting `bareGithubRemoteUsesKeychainToken` / `resolveRepoDefaultAccount` into `src/store/accountBindings.ts` keeps `src/store/accounts.ts` under the 400-line ceiling; all touched files pass `bun run sizes`.

## Goals / Non-Goals

**Goals:**
- Keep PR account resolution on bare GitHub HTTPS remotes in lockstep with `RemoteAccountPicker` and `transportAuthForRemote` so a selected/active keychain token is never shadowed by a stale legacy `localStorage` `gh` binding.
- Classify `gh` authentication, scope, and 403/PR-permission failures on `provider == "native"` (keychain token) accounts into actionable keychain-token messages naming `@<login>` and `<host>`, without suggesting `gh auth login` or `gh auth refresh`.
- Offer direct **Update token** and **Switch account** buttons in the PR error panel when a GitHub keychain token fails.

**Non-Goals:**
- Changing SSH remote PR account resolution (SSH remotes do not use keychain tokens for transport and retain stored `gh` PR bindings).
- Changing HTTPS remotes whose URL explicitly pins a `gh` username (`https://alice@github.com/...`).
- Changing `gh` CLI error copy when `provider == "gh"` or `account` is `None`.

## Decisions

### 1. Suppress stale legacy `gh` bindings in `resolveRepoDefaultAccount` when a bare GitHub HTTPS remote resolves to a saved keychain token

- **Approach:** Add pure helpers `bareGithubRemoteUsesKeychainToken` and `resolveRepoDefaultAccount` in `src/store/accountBindings.ts` and call them from `syncRepoAccount` (`src/store/accounts.ts`). When `defaultRemote` is a local bare GitHub HTTPS remote (`!isRemoteLocator(path)`, `!defaultInfo.ssh`, `!defaultInfo.user`, `provider === "github"`, `credentialHost !== null`) and a GitHub keychain token resolves for that host (`pickProviderTokenForHost(..., chosen)`), ignore `storedDefault` (stale legacy `localStorage` `gh` binding) and skip legacy remote-URL username migration so `repoAccountRef` stays `null` and `prAccountRef()` resolves to `githubTokenRef()`.
- **Alternative considered:** Changing `prAccountRef()` to prefer `githubTokenRef()` over `repoAccountRef`. Rejected because `repoAccountRef` is intentionally authoritative when a `gh` account is explicitly pinned (via HTTPS URL username or on an SSH remote — covered by existing tests in `providerToken.test.ts`). Suppressing only the *legacy* `storedDefault` fallback on bare HTTPS remotes preserves both explicit `gh` bindings and SSH bindings.

### 2. Preserve `provider == "native"` in `GithubError::from_command_in` for auth, scope, and PR-permission failures

- **Approach:** Share `NATIVE_PROVIDER` (`"native"`) from `src-tauri/src/git/forge/domain.rs` (imported by `gh_provider.rs`) and pass a private `AuthSource` enum (`GhCli` | `NativeToken`) into `GithubError::classify`:
  - **Auth rejection** (`"not logged in"`, `"authentication"`, `"bad credentials"`, `"gh auth login"`): for `NativeToken`, set `hint: Some(rejected_keychain_token_hint(host, account))` naming `@<login>` and `<host>` and pointing to **Settings → Accounts** / **Repository → Remote access**.
  - **Missing PR permission / scope** (`"gh auth refresh"`, `"needs the" && "scope"`, `"permission"`, `"forbidden"`, `"http 403"`, `"resource not accessible"`): for `NativeToken`, return `NotAuthenticated` with `hint: Some(keychain_token_pr_permission_hint(host, account))` explaining that the saved token does not allow pull requests, naming fine-grained (`Pull requests: Read` / `Read and write`) and classic (`repo`) permissions, and pointing to **Settings → Accounts** / **Repository → Remote access** — never mentioning `gh auth login` or `gh auth refresh`.
  - Keep `missing_keychain_token` in `gh_provider.rs` unchanged.
- **Alternative considered:** Mapping `native` errors separately at every call site in `gh_provider.rs`. Rejected because `gh_provider.rs` has 16+ read/write methods that all funnel through `GithubError::from_command_in` — handling `AuthSource::NativeToken` in `from_command_in` guarantees reads and writes stay consistent automatically.

### 3. Surface one-click recovery actions in `LeftPanel.tsx` for GitHub keychain-token PR errors

- **Approach:** In `src/features/pull-requests/LeftPanel.tsx`, when `prError` is shown and `forge?.kind === ForgeKind.GitHub && prAccountProvider === "native"`, render **Update token** (`openSettings("accounts")`) and **Switch account** (`openRepoSettings("remotes")`) buttons matching `ServerLoginHint.tsx`'s button styling, localized in `en/pulls.json` and `zh-CN/pulls.json`.
- **Alternative considered:** Parsing error strings in the frontend to decide when to show buttons. Rejected — gating on the structured store state (`forge.kind === GitHub` and `prAccountRef()?.provider === "native"`) avoids brittle string matching and works across all locales.

## Risks / Trade-offs

- **[Risk] A user with a bare GitHub HTTPS remote, a legacy `gh` binding, and a saved GitHub keychain token will move from the legacy `gh` binding to the keychain token for PRs** → **Mitigation:** That matches what `RemoteAccountPicker` already displays and what `fetch`/`pull`/`push` already use, eliminating the split-brain state. Users who want `gh` can pick the `gh` account in Remote access (which writes the username to the remote URL).
- **[Risk] Over-broad matching of `gh` stderr strings could misclassify unrelated errors as token rejection** → **Mitigation:** Keep existing auth matchers unchanged for `NotAuthenticated` and only add the explicit `gh auth refresh` / scope matcher for `provider == "native"`, backed by unit tests on realistic `gh` stderr payloads.
