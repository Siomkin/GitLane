# Design

## Context

See `proposal.md` for motivation and scope, and the delta specs (`specs/forge/gitea/spec.md`, `specs/pull-requests/detail/spec.md`, `specs/remote/ssh-repos/spec.md`) for observable requirements.

Today:
- Forge classification (`src-tauri/src/git/forge/parsing.rs::classify_host` and `src/lib/remotes.ts::providerForHost`) depends solely on hostname labels.
- `src-tauri/src/git/forge/resolution.rs::web_root` keeps explicit ports on HTTP(S) remotes, but falls back to `https://{host}` for SSH/scp remotes; `RepoForge.host` and `RemoteUrlInfo.host` strip ports.
- `src-tauri/src/git/forge/service.rs::provider_for` maps `None` to `GhProvider` and rejects `ForgeKind::Gitea` / `ForgeKind::Forgejo` with `UnsupportedForge`.
- `src-tauri/src/git/forge/rest.rs` provides a shared, secret-redacting REST shell (`RestClient`) already used by GitLab and Bitbucket (`UreqTransport`).
- `src-tauri/src/commands/remote.rs` forwards remote-capable commands to `gitlane-agent` over SSH; local keychain tokens never leave the desktop host.

## Goals / Non-Goals

**Goals:**
- Persist per-remote forge overrides cleanly in repository-local `.git/config` so local and SSH remote repositories read identical metadata without extra sync.
- Keep `repo_forge` / `summary()` strictly offline (`libgit2`-only) while offering an explicit on-demand server probe in the Remotes edit UI.
- Support Gitea and Forgejo pull requests through one shared `GiteaProvider` adapter over `rest::RestClient` and the existing OS keychain token store.
- Preserve scheme, explicit port, and optional reverse-proxy subpath across web links, display hosts, help URLs, and REST API base URLs.
- Keep all touched Rust and TypeScript files under the `bun run sizes` ratchet ceiling.

**Non-Goals:**
- No new Tauri plugins, Cargo crates, or npm/bun packages (verified against `docs/tauri-plugin-decisions.md`—uses existing `ureq` via `UreqTransport`, `git2`, `git`, and OS keychain).
- No PR comment authoring UI or write endpoint (read-only flat list matches `pull-requests/detail`).
- No forwarding of local keychain tokens over SSH (`remote/ssh-repos` Option A boundary).

## Decisions

### 1. Engine choice per operation
- **Reads (`libgit2`):** Reading `remote.<name>.gitlaneForge` and `remote.<name>.gitlaneWebUrl` happens inside `git2::Repository` during `list_remotes`, `repo_forge` (`summary()`), `detect()`, and `resolve_repository()` — zero subprocesses, zero network calls.
- **Writes (`git` CLI):** Saving or clearing `remote.<name>.gitlaneForge` and `remote.<name>.gitlaneWebUrl` shells out to real `git config --local` / `git config --local --unset-all` in `src-tauri/src/git/write/remotes.rs` (never `libgit2` config writes), with strict input validation and `--` argument separation.
- **Forge PR operations (`forge::context()`):** Handled by a new `GiteaProvider` (`src-tauri/src/git/forge/gitea/`) implementing `GithubProvider` over `rest::RestClient`, identical in structure to `src-tauri/src/git/forge/bitbucket/`.
- **On-demand server probe (`HttpTransport` / `UreqTransport`):** Unauthenticated bounded `GET {webRoot}/api/v1/version` (and optional `/api/v4/version` check if needed) in `src-tauri/src/git/forge/probe.rs` with short connect/read timeout (e.g. 5 s) and small response byte cap (e.g. 16 KiB).

### 2. Per-remote `.git/config` schema and precedence
- Keys stored in repository-local git config:
  - `remote.<name>.gitlaneForge` — allowlisted lowercase `ForgeKind::key()` values (`github`, `gitlab`, `bitbucket`, `gitea`, `forgejo`, `azure-devops`). Omitted/unset means auto-detect.
  - `remote.<name>.gitlaneWebUrl` — validated `http://` or `https://` origin with optional port and optional subpath (e.g. `https://git.example.com:3000` or `http://git.lan:3000/git`), normalized without trailing slash, query, fragment, or userinfo/credentials.
- **Alternative considered:** Storing overrides in app-local `localStorage` / Zustand or app-data JSON keyed by repo path. Rejected because SSH remote tabs and linked worktrees would diverge from the repo's own config and require cross-machine path-key translation; `.git/config` is natively shared across worktrees and read directly by `gitlane-agent` over SSH.
- **Resolution precedence (`resolution/overrides.rs`):**
  1. `ForgeKind`: `remote.<name>.gitlaneForge` if valid → else `classify_host(&host)`.
  2. Web root (`web_root_for_remote`): `remote.<name>.gitlaneWebUrl` if valid → else HTTP(S) remote's `{scheme}://{authority}` (preserving explicit port) → else `https://{host}` for SSH/scp remotes.
  3. Subpath handling for `owner/repo`: when a Web URL override or HTTP(S) URL includes a subpath prefix (e.g. `/git`), strip that prefix when deriving `(owner, repo)` so `{webRoot}/{owner}/{repo}` and `{webRoot}/api/v1/repos/{owner}/{repo}` never double the subpath.
  4. Display host / authority: expose `api_authority` / preserve port in `RepoForge.host` (or a dedicated display authority derived from `web_url` so `git.example.com:3000` is shown consistently while keeping port-insensitive host matching intact in `ApiAuthority`).

### 3. Fixing `provider_for(None)` without breaking GHES
- Currently `provider_for(None)` unconditionally returns `&GH`, causing unclassified custom domains to fail with `gh auth login` errors.
- Change `service::context` / `provider_for`:
  - Only route an unclassified host (`None`) to `GhProvider` when the caller explicitly passes a bound GitHub account ref matching that host (preserving legacy GHES without an override); otherwise return `GithubError::UnsupportedForge { forge: "this host", host }`.
  - Users on GHES can also explicitly set `remote.<name>.gitlaneForge = github` (with optional `gitlaneWebUrl` for custom ports).

### 4. Shared `GiteaProvider` for Gitea & Forgejo
- Module layout (mirrors `src-tauri/src/git/forge/bitbucket/`):
  - `src-tauri/src/git/forge/gitea/mod.rs` — `GiteaProvider` (`ForgeKind::Gitea` and `ForgeKind::Forgejo` share the implementation, parameterized by `ForgeKind` for `ForgeIdentity` label and keychain provider key, or two unit structs `GITEA` / `FORGEJO` delegating to one shared core so keychain entries stay cleanly scoped by provider key `gitea` vs `forgejo`).
  - `src-tauri/src/git/forge/gitea/transport.rs` — `GiteaApi` trait + `RestClient` wrapper using `rest::RestClient` with `base_url: format!("{web_root}/api/v1")`, `auth: format!("token {token}")`, and status→error mapping (401 rejected token vs 403 missing scope vs missing token).
  - `src-tauri/src/git/forge/gitea/dto.rs` — serde DTOs for Gitea REST v1 pulls, users, branches, commits, issue comments, reviews.
  - `src-tauri/src/git/forge/gitea/ops.rs` — operations (`list_prs`, `pr_detail` + flat `GET /issues/{index}/comments`, `pr_url`, `pr_commits`, `pr_diff` via `GET /pulls/{index}.diff` with `DIFF_STDOUT_LIMIT`, `create_pr`, `approve_pr` via `POST /pulls/{index}/reviews` with `{"event":"APPROVED"}`, `merge_pr` via `POST /pulls/{index}/merge` supporting `merge`/`squash`/`rebase` + `delete_branch_after_merge`, `set_pr_state` via `PATCH /pulls/{index}` with `{"state":"closed"|"open"}`).
- **Capabilities:**
  - `create: true`
  - `merge_methods: &[MergeMethod::Merge, MergeMethod::Squash, MergeMethod::Rebase]`
  - `state_actions: &[PrStateAction::Close, PrStateAction::Reopen]` (note: Gitea marks drafts via title prefix `WIP:` rather than a dedicated ready endpoint; omit `Ready` unless explicitly mapped).
  - `delete_branch: true`, `stacks: false`.
- **Redirect & secret safety:** Enforce same-origin (exact scheme + host + port) check before re-attaching `Authorization` on redirects (e.g. `.diff` redirects), and register raw token + `Authorization: token <token>` in `rest::RestClient` redaction list.
- **Plain HTTP scheme support:** Carry the resolved scheme/base URL (`web_root`) on `GithubRepository` (or derive it via `resolution::web_root_for_project`) so `GiteaProvider` supports self-hosted `http://` instances on LANs instead of hardcoding `https://`.
- **Remote SSH boundary (`on_agent()`):** Add `ForgeKind::Gitea | ForgeKind::Forgejo` alongside `ForgeKind::Bitbucket | ForgeKind::CursorOrigin` in `service::provider_for` (`on_agent() => Err(GithubError::UnsupportedOnRemote { ... })`) and in `src/lib/forgeHelp.ts::remotePullRequestsUnavailable`.

### 5. Four-layer IPC contract & remote classification
1. **Extend `RemoteInfo` (read):**
   - Impl: `src-tauri/src/git/read/remotes.rs` (reads `remote.<name>.gitlaneForge` and `remote.<name>.gitlaneWebUrl` via `resolution::overrides`)
   - Command + handler: existing `list_remotes` in `commands/remotes.rs` (already remote-capable)
   - Types: `RemoteInfo` in `src-tauri/src/git/types/repo.rs` adds `#[serde(skip_serializing_if = "Option::is_none")] pub forge_override: Option<String>` and `pub web_url_override: Option<String>` (mirrors in `src/lib/api/git/types/repo.ts`)
   - TS API: `src/lib/api/git/remotes.ts` (already returns `RemoteInfo[]`)
2. **New command `set_remote_forge_config` (write, remote-capable):**
   - Impl: `src-tauri/src/git/write/remotes.rs::set_remote_forge_config(path, name, forge, web_url)` (shells out to `git config --local` / `--unset-all`)
   - Command + handler: `#[tauri::command] pub async fn set_remote_forge_config(...)` in `src-tauri/src/commands/remotes.rs` + `generate_handler!` in `src-tauri/src/lib.rs`
   - Remote classification: add `"set_remote_forge_config"` to `src-tauri/src/agent/dispatch.rs` so editing remote forge/Web URL works on SSH remote repos too
   - Types + TS API: `src/lib/api/git/remotes.ts::setRemoteForgeConfig(path, name, forge, webUrl)`
3. **New command `probe_remote_forge` (on-demand HTTP probe, `LOCAL_ONLY`):**
   - Impl: `src-tauri/src/git/forge/probe.rs::probe_remote_forge(web_url)` (unauthenticated `GET {web_url}/api/v1/version`, bounded timeout & bytes)
   - Command + handler: `#[tauri::command] pub async fn probe_remote_forge(...)` in `src-tauri/src/commands/providers.rs` + `generate_handler!` in `src-tauri/src/lib.rs`
   - Remote classification: add `"probe_remote_forge"` to `LOCAL_ONLY` in `src-tauri/src/commands/registration_tests/remote_split.rs` (takes a URL, not a repo `path` locator; runs from desktop network, or returns clean failure if unreachable)
   - Types + TS API: `ForgeProbeResult { kind: Option<String>, version: Option<String>, web_url: String }` in `src-tauri/src/git/types/` (or `providers` types) + `src/lib/api/providers.ts::probeRemoteForge(webUrl)`
4. **Extend `TokenProvider` / `save_provider_token` allowlist:**
   - Ensure `"gitea"` and `"forgejo"` are accepted by `save_provider_token` / `delete_provider_token` / `has_provider_token` / `TokenProvider` union (`src/lib/api/providers.ts`, `src-tauri/src/commands/providers.rs`, `src/lib/forgeHelp.ts`). No new secret-bearing commands are added.

### 6. Frontend state ownership & UI composition
- **Zustand stores:**
  - `useRepo` (`src/store/repoWriteActions/remotes.ts`): add `setRemoteForgeConfig(name, forge, webUrl)` action that calls `api.setRemoteForgeConfig(...)` and refreshes remotes + `forge`.
  - `useAccounts` (`src/store/accounts/`): add `giteaPr()` / `forgejoPr()` (or unified `providerTokenPr(provider)` helper) matching `bitbucketPr()`, wired into `prAccountRef()`, `RemotesPanel`, and `ProviderIndicator`.
  - No new Zustand store and no `services/` layer.
- **Provider indicator & Remote SSH chip:**
  - `src/components/chrome/action-bar/provider-indicator/state.ts`: add `giteaReady` / `forgejoReady` checks (same pattern as `bitbucketReady`).
  - `src/components/chrome/action-bar/provider-indicator/model.ts`: add Gitea & Forgejo entries to `PR_FORGE_SPEC` with `/pulls`, `/issues`, `/settings` links built from `forge.webUrl` (preserving `:port`) and display authority from `webUrl` instead of portless `forge.host`.
  - `src/components/chrome/action-bar/RemoteHostIndicator.tsx`: render `forge.forge ?? displayAuthority(forge)` and open `forge.webUrl` (preserving `:port` for both HTTPS remotes and SSH remotes with `gitlaneWebUrl`).
- **Remotes panel:**
  - Extract `RemoteForgeConfigFields.tsx` inside `src/components/chrome/repo-settings/remotes-panel/` for the Forge Type selector, **Detect** button, and Web & API Base URL input inside `RemoteRow` edit mode, plus an inline `Set forge…` button on unrecognized remotes that opens edit mode directly.
  - Display `credentialHost` / resolved web authority (with `:port`) in `RemoteRow` and `RemoteSummaryCard`.
- **Accounts panel & help URLs:**
  - Add `"gitea"` and `"forgejo"` to `VISIBLE_PROVIDER_KEYS`, `PULL_REQUEST_PROVIDERS`, `PROVIDER_TOKEN_AUTH_PROVIDERS`, and `DEFAULT_PROVIDER_TOKEN_PR_SAVE_PROVIDERS`.
  - Update `tokenHelp` and `sshKeyHelp` in `src/lib/forgeHelp.ts` to accept an optional web origin/scheme (or `host:port` preserving port) and generate `{origin}/user/settings/applications` and `{origin}/user/settings/keys` for Gitea/Forgejo.
  - Add Gitea/Forgejo scope hints (`repository`, `issue`) in `TokenMethod.tsx`.
- **Branch/commit URLs (`src/lib/forgeUrls.ts`):**
  - Split `ForgeKind.Gitea` and `ForgeKind.Forgejo` out of GitHub's `/tree/${ref}` branch case into `${root}/src/branch/${ref}`.

### 7. Size-ceiling plan (`bun run sizes`)
- `src/lib/remotes.ts` is at **399 lines** (ceiling: 400). Place new remote-override & display-authority helpers in a new sibling `src/lib/remoteForge.ts` rather than adding lines to `remotes.ts`.
- `src-tauri/src/git/forge/resolution.rs` (740 lines including tests). Extract `.git/config` override reading & web-root resolution into `src-tauri/src/git/forge/resolution/overrides.rs`, and server probing into `src-tauri/src/git/forge/probe.rs`.
- `src/components/chrome/repo-settings/remotes-panel/RemoteRow.tsx` (196 lines). Extract forge override fields into `RemoteForgeConfigFields.tsx` so `RemoteRow.tsx` stays well under 250 lines.
- `src-tauri/src/git/forge/gitea/` is split into cohesive `mod.rs`, `transport.rs`, `dto.rs`, `ops.rs` submodules from day one (each < 300 lines).

## Risks / Trade-offs

- **Reverse-proxy subpath parsing (`https://host:3000/git/owner/repo`)** → When `gitlaneWebUrl` includes a path prefix (`/git`), strip that prefix from `remote_path` before splitting `owner/repo` and add unit tests covering root-hosted and subpath-hosted URLs.
- **Plain HTTP self-hosted instances & TLS errors** → `GiteaProvider` respects the `http://` scheme when the remote URL or `gitlaneWebUrl` explicitly uses `http://`, while still stripping `Authorization` on any redirect that changes scheme, host, or port. Self-signed HTTPS certs remain subject to OS/TLS verification (no insecure TLS bypass).
- **Pre-existing GHES repos without a forge override** → Preserving `None → GhProvider` strictly when a bound GitHub account matches the host avoids breaking GHES users while ensuring unclassified Gitea/custom hosts fail explicitly instead of calling `gh`.
- **Coverage ratchet (`bun run coverage`)** → Every newly added TS module (`src/lib/remoteForge.ts`, `RemoteForgeConfigFields.tsx`) and modified file must ship with focused Vitest unit/component tests so per-file line coverage clears `scripts/check-coverage.mjs`.
