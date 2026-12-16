# Auth, Multi-Account, and Identity Model

## Two-noun identity model: accounts authenticate, identities author

- **Accounts** (`src/store/accounts.ts`) drive **PR / clone / fetch / pull / push auth only** —
  for git transport **per remote**, and **git-natively**: the account is the HTTPS remote URL's
  username (`gitcredentials(7)` — credential helpers resolve by that username), written by the
  Remotes picker via `git remote set-url` and *derived* back from the remote list so the same
  choice works in a terminal.
- **Identity cards** (`src/store/identities.ts`, GL-130) control who the repo commits as: a plain
  name/email (+ optional signing) entry applied to the repo's *local* git config via
  `set_repo_identity` (never global; `commit` can also pin author/committer per commit), with
  "this computer" (global config) as the default when nothing is pinned.
- Accounts and identities are fully decoupled: accounts never prefill identity cards or rewrite
  `user.name`/`user.email`. The repo Identity panel is one freely-editable name/email card with
  saved cards as presets; its only prefill is adopting the repo's current git-config identity
  (`CommitAsZone`). A repo is fully usable with no account at all.

## GitHub & `gh` multi-account binding

`gh` can be logged into several accounts across GitHub.com and GitHub Enterprise hosts.
Rather than mutating the user's global `gh auth switch` state, GitLane binds each repository
to one account ref (`{ provider: "gh", host, accountId, login }`). Legacy username bindings
are migrated only after resolving against loaded `gh` accounts so a temporarily missing
account does not silently switch identity.

- **PR / API operations:** The account ref crosses IPC, and provider tokens are resolved in
  the backend immediately before the operation via `GithubProvider`, passed to the child
  process via `GH_TOKEN`, and dropped. Repository/account host mismatches fail before PR
  operations.
- **Git transport:** Because `gh auth git-credential` answers only for `gh`'s *active* account,
  GitHub remotes get an inline helper that resolves the bound login's token
  (`gh auth token --user`) and pins it via `GH_TOKEN` for that one `gh` child — never in git's
  env (though a hook can run the helper it inherits) and never running `gh auth switch`.
- **Non-GitHub HTTPS remotes:** GitLab, Bitbucket, Azure Repos, Cursor Origin, and unknown
  HTTPS remotes use the user's configured git credential helper / GCM. Never inject `gh`
  credentials for `origin.cursor.com`. The app can send a non-GitHub token/password once to
  `git credential approve` so Git's helper stores it; GitLane itself must never store it.
- **SSH remotes:** Select their account via the SSH key. Only the PR-API account keeps a small
  `localStorage` binding.

### CLI capability baselines

- GitHub / PR features require `gh` **2.95.0 or newer**. The backend checks a non-secret
  capability baseline before GitHub operations: `gh version`, `gh auth status --json hosts`,
  `gh auth token --hostname <host> --user <login>`, `gh pr diff --patch --color never`, and
  `gh api graphql`.
- Cursor Origin PR features use the user's signed-in `origin` CLI session and require
  `pr diff --patch`, `api`, and `pr thread` support.

## Provider tokens (keychain) and native OAuth

GitLane can own a provider token (`providerToken` transport mode, GL-132):

- Stored in the OS keychain (`src-tauri/src/secrets.rs`, `keyring` crate, GitLane-namespaced
  service) and fed to git by pointing `GIT_ASKPASS` at this binary. The parent reads the token
  into a command-scoped loopback broker, and the re-entrant credential bridge
  (`src-tauri/src/git/credential_bridge.rs`) asks that broker to answer git's prompt so the
  token never crosses IPC.
- `provider_token_status` (run at launch) matches the keychain item by attributes on macOS and
  reads no secret, avoiding macOS keychain prompts on unsigned/updated builds.
- In-app capture is currently a pasted PAT. Keychain tokens drive git transport across
  GitHub, GitLab, Bitbucket, Gitea, and Forgejo, `gh`-backed GitHub PRs, and REST PR calls for
  GitLab, Bitbucket, Gitea, and Forgejo. Gitea and Forgejo share `GiteaProvider`
  (`src-tauri/src/git/forge/gitea/`), calling `{webRoot}/api/v1` with `Authorization: token
  <token>` (redacted in all errors, stripped on cross-origin or scheme-downgrade redirects) and
  distinguishing missing tokens from HTTP 401/403 rejections. Per-remote overrides in local
  `.git/config` (`remote.<name>.gitlaneForge` and `remote.<name>.gitlaneWebUrl`) classify
  self-hosted instances on custom domains, ports, plain `http://`, or reverse-proxy subpaths
  without mutating global config or performing background network probes (`probe_remote_forge`
  runs only on explicit user action in Repository → Remotes).
- **Native OAuth** (GL-139, `src-tauri/src/git/oauth/`): implements GitLab device flow
  (RFC 8628) and Bitbucket PKCE loopback (RFC 8252), storing tokens in the same keychain and
  authenticating git as a sentinel username (`oauth2` / `x-token-auth`). Its UI entry point is
  currently unreachable (`openProviderOauthSignin` is only called in tests; `ProviderOauthDialog`
  in `src/components/chrome/overlays/provider-oauth/` is kept as a future entry point, #448 /
  `e0bd6db7`). Public client IDs live in `src-tauri/src/git/oauth/config.rs`
  (`GITLANE_GITLAB_OAUTH_CLIENT_ID` / `GITLANE_BITBUCKET_OAUTH_CLIENT_ID`), overridable per host
  via `src-tauri/src/git/oauth/client_ids.rs` (the in-app "Set up OAuth" client-id UI was
  removed in the same change, so nothing in the frontend writes that override today; the
  command layer resolves the app-data dir and passes it in — nothing under `git/` touches Tauri,
  see [architecture-rules-rust.md §4](../rules/architecture-rules-rust.md)). Outbound HTTP
  (`ureq` + rustls) is confined to `oauth/http.rs` behind an `HttpTransport` trait so flows
  unit-test against a mock, an in-memory keychain, and a virtual clock; it runs in the Rust
  process, so no CSP change is needed. See [provider-oauth-setup.md](../provider-oauth-setup.md).

## Transport resolution and secret-handling invariants

- Transport auth resolves to `TransportCredential` (`None` / `CredentialHelper` / `Gh` / `Glab` /
  `ProviderToken`) in `src-tauri/src/git/transport_auth.rs`; the ref crossing IPC carries only
  a non-secret `providerAccountId` locator.
- **Exactly three commands may carry a user-entered secret:**
  1. `approve_https_credential` — pipes once directly to `git credential approve`.
  2. `save_provider_token` — writes straight to the OS keychain.
  3. `answer_ssh_prompt` — hands an SSH password/passphrase only to the asking `ssh` askpass helper.
  Each must never persist, log, echo, or return the secret; no other command may declare a
  credential parameter, and no store state, persisted setting, event payload, or log line may
  contain one.
- **Two distinct verbs:** provider **sign-out** (`delete_provider_token`) deletes GitLane's
  keychain token; **forget saved HTTPS credential** (`reject_https_credential` → `git credential
  reject`) erases what the user's own Git helper stored.
- `git`/`gh` errors are secret-redacted (`src-tauri/src/redact.rs`) before surfacing.

## Per-remote GitHub account picker

A GitHub remote's account picker lists the host's `gh` accounts and keychain tokens, and a
keychain token can be chosen per remote. `transportAuthForRemote` matches a URL username
against `gh` logins first (case-insensitive), so a token whose login a `gh` account shares is
selected by a URL with **no username** plus a saved per-remote choice
(`gitlane.remoteTokenChoices`, token lookup keys only); any other token is selected by its own
username. With a token saved for the host, a URL with no username uses a token, so the picker
hides "System git credentials" until the token is signed out. Repositories opened over SSH use
the server's credentials and are not offered this computer's tokens.
