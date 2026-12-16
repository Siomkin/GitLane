# Proposal

- **Issue / Tracker:** GitHub issue #755 (no Jira key)
- **Processes touched:** Rust backend (`src-tauri/` + `gitlane-agent`), Tauri IPC (remote metadata, forge override config, on-demand server probe), and React/TypeScript frontend (`src/`).

## Why

Self-hosted Gitea and Forgejo servers on custom domains (without a `gitea` or `forgejo` hostname label) and custom ports (e.g. `https://git.example.com:3000/alice/acme-api`) are currently unclassified (`unsupported` / `No PRs`), silently fall back to the GitHub `gh` CLI on PR calls, drop custom ports on SSH remotes and host/help displays, generate broken `/tree/` branch links instead of `/src/branch/`, and have no pull-request provider implementation in GitLane.

## What Changes

- **Per-remote forge type & Web/API URL overrides (`.git/config`):** Allow configuring an optional forge type (`remote.<name>.gitlaneForge`) and Web/API base URL (`remote.<name>.gitlaneWebUrl`, including scheme, custom port, and optional subpath) per remote in **Repository → Remotes**, backed by real `git config` writes and `libgit2` reads so both local and SSH remote repositories read the exact same configuration.
- **On-demand forge detection probe:** Add an explicit **Detect** action in the Remotes edit form that probes `{webRoot}/api/v1/version` (or equivalent forge version endpoint) on user request—keeping `repo_forge` / `summary()` a pure, offline `libgit2` read.
- **Port-preserving URLs & Gitea/Forgejo branch paths:**
  - Preserve scheme, custom port, and optional subpath across `RepoForge.webUrl`, `RepoForge.host`/authority display, `RemoteHostIndicator`, `ProviderPopover`, branch/commit context menus, and `forgeHelp.ts` token/SSH key pages (`/user/settings/applications`, `/user/settings/keys`).
  - Fix Gitea and Forgejo branch links in `src/lib/forgeUrls.ts` from `/tree/{ref}` to `/src/branch/{ref}`.
- **Eliminate silent fallback to `gh` for unrecognized hosts:** Update `forge::service::provider_for` so an unclassified host (`None`) returns an explicit `UnsupportedForge` error unless an explicit GitHub/GHES override or bound GitHub account applies—never invoking `gh` against a self-hosted non-GitHub server.
- **Shared Gitea & Forgejo pull-request provider:** Add `src-tauri/src/git/forge/gitea/` (copying the `src-tauri/src/git/forge/bitbucket/` + `src-tauri/src/git/forge/rest.rs` pattern) serving both `ForgeKind::Gitea` and `ForgeKind::Forgejo` over REST API v1 (`{webRoot}/api/v1`, `Authorization: token <token>`, keychain-backed) with list, detail + read-only flat comments, commits, diff, create, bodyless approve, merge/squash/rebase (+ delete branch), and close/reopen.
- **Settings → Accounts onboarding:** Promote Gitea and Forgejo to **Full support** in the Accounts provider picker, wiring them into the existing `KeychainTokenForm` (custom `host:port` shown upfront, prefilled from the active repo's remote or Web URL override).
- **Remote SSH boundary (Option A):** Keep local OS keychain tokens strictly local. On SSH remote tabs, per-remote `.git/config` overrides and all port-preserving web links work identically, while Gitea and Forgejo PR commands return `unsupportedOnRemote` (matching Bitbucket and Cursor Origin).

## Capabilities

### New Capabilities
- `forge/gitea`: Per-remote forge type and Web/API URL overrides, on-demand server forge probing, explicit unsupported handling for unrecognized hosts, and the shared Gitea/Forgejo REST API v1 pull-request provider with keychain token authentication.

### Modified Capabilities
- `pull-requests/detail`: Extend port/scheme preservation for provider web links to cover SSH/scp remotes with a configured Web URL override, Gitea/Forgejo `/src/branch/<ref>` branch links, and port-preserving host/help links.
- `remote/ssh-repos`: Honor per-remote `.git/config` forge and Web URL overrides (preserving custom ports) in the SSH remote hosting indicator, and extend the server-scoped PR boundary so Gitea and Forgejo stay `unsupportedOnRemote` alongside Bitbucket and Cursor Origin.

## Non-goals

- **No in-app PR comment composer or threaded line-review authoring:** Matches `pull-requests/detail`'s read-only discussion rule; comments are displayed as a flat read-only list and authoring links out to the forge web UI.
- **No forwarding of local keychain tokens to SSH remote servers** and no server-side `tea` CLI PR adapter in this change (Option A).
- **No OAuth browser flow for Gitea/Forgejo:** Personal access tokens stored in the OS keychain (via existing `save_provider_token`) are the single supported auth mechanism here.
- **No automatic background network probing on repository open:** `repo_forge` stays pure `libgit2`; probing only runs when the user clicks **Detect**.
- **No Bitbucket Server / Azure DevOps PR provider implementation.**

## Impact

- **Reference modules to copy:**
  - REST PR adapter + keychain lookup: `src-tauri/src/git/forge/bitbucket/` + `src-tauri/src/git/forge/rest.rs`
  - Git remote config mutations: `src-tauri/src/git/write/remotes.rs`
  - Accounts token onboarding: `src/components/chrome/settings/accounts-panel/provider-connect/KeychainTokenForm.tsx`
- **Secrets, auth & IPC risk:**
  - Provider tokens MUST stay out of JS/Zustand state, `.git/config`, logs, error strings, and IPC responses. Only the existing `save_provider_token` (OS keychain) and `approve_https_credential` (git credential helper) commands accept user-entered secrets transiently; no new command accepts a secret parameter.
  - The on-demand forge probe (`probe_remote_forge`) is unauthenticated (`GET {origin}/api/v1/version`), validates scheme (`http://` / `https://` only), enforces a short timeout and bounded response size, and never sends credentials.
  - Gitea REST requests MUST strip `Authorization` on cross-origin or scheme-downgrade redirects and redact the raw token + `Authorization: token …` header via `rest::RestClient`.
  - Writing `remote.<name>.gitlaneForge` / `remote.<name>.gitlaneWebUrl` MUST validate remote names, allowlist forge enum values, reject credentials/userinfo or non-HTTP(S) schemes in `gitlaneWebUrl`, and shell out via real `git config` (`--local`) with `--` argument separation.
- **IPC & remote classification:** New/extended remote config commands (`set_remote_forge_config`, `probe_remote_forge`) will land across all 4 IPC layers and be classified in `agent/dispatch.rs` (`set_remote_forge_config` remote-capable so SSH remote tabs can edit `.git/config`; `probe_remote_forge` local-only or explicitly classified per `remote_split.rs`).
- **i18n:** Updates across all 6 frontend locales (`en`, `de`, `es`, `fr`, `ru`, `zh-CN`).
