# Tauri plugin decision record

Jira: GL-46

This record audits Tauri v2 plugins against GitLane's architecture. It is not a
catalog mirror; it is the local allow/defer/avoid decision for dependencies that
affect native capabilities, storage, subprocesses, and secrets.

Sources checked:

- Current inventory: `package.json`, `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`,
  `src-tauri/capabilities/default.json`, `src-tauri/tauri.conf.json`.
- Official Tauri v2 plugin docs: https://v2.tauri.app/plugin/
- Related GitLane roadmap: `docs/github-provider-auth-roadmap.md`.

## Current inventory

GitLane currently installs only the plugins needed by existing product behavior:

| Plugin | Rust crate | JS package | Registration/config site | Capability | Why it is installed |
| --- | --- | --- | --- | --- | --- |
| Dialog | `tauri-plugin-dialog` | `@tauri-apps/plugin-dialog` | `src-tauri/src/lib.rs` builder plugin | `dialog:default` | Native repo/file selection and confirmation surfaces. |
| Opener | `tauri-plugin-opener` | `@tauri-apps/plugin-opener` | `src-tauri/src/lib.rs` builder plugin | `opener:default` | Open external links/files through the OS without the broader shell plugin. |
| Window State | `tauri-plugin-window-state` | none | `src-tauri/src/lib.rs` builder plugin | `window-state:default` | Persist main window size and position across launches. |
| Updater | `tauri-plugin-updater` | `@tauri-apps/plugin-updater` | `src-tauri/src/lib.rs` setup hook; `src-tauri/tauri.conf.json` endpoints/signing key | `updater:default` | GL-24 in-app update flow backed by signed GitHub Release artifacts. |
| Process | `tauri-plugin-process` | `@tauri-apps/plugin-process` | `src-tauri/src/lib.rs` builder plugin | `process:allow-restart` | Relaunch after an update install. Exit is intentionally not granted. |
| Single Instance | `tauri-plugin-single-instance` | none | `src-tauri/src/lib.rs` builder plugin (`#[cfg(not(debug_assertions))]`) | none | Forward direct CLI invocations (`gitlane .`) to the running release window across macOS, Linux, and Windows while keeping debug (`tauri dev`) launches isolated. |

`src-tauri/capabilities/default.json` is the capability inventory of record.
Adding a plugin is not complete until its permissions are added narrowly there
and the reason is documented in this file.

Each permission has a JS call site. Do not add a grant without a matching
caller; do not leave a caller after removing a grant.

| Permission | JS call site |
| --- | --- |
| `core:app:allow-version` | `src/lib/updater.ts` (`getVersion`) |
| `core:event:allow-listen` | `src/lib/api/events.ts` (`listenTyped` → `listen`) |
| `core:event:allow-unlisten` | Same listeners' returned `UnlistenFn` |
| `core:event:allow-emit` | `src/lib/api/events.ts` (`acknowledgeCloseRequest`): tells the macOS Quit item the webview is responsive |
| `core:window:allow-start-dragging` | `src/components/chrome/TitleBar.tsx` (`data-tauri-drag-region`, three sites) |
| `core:window:allow-start-resize-dragging` | `src/components/chrome/WindowResizeHandles.tsx` |
| `core:window:allow-set-decorations` | `WindowResizeHandles.tsx` |
| `core:window:allow-minimize` | `src/components/chrome/WindowControls.tsx` |
| `core:window:allow-toggle-maximize` | `WindowControls.tsx` |
| `core:window:allow-internal-toggle-maximize` | Title-bar double-click on a drag region (GL-253); not invoked from JS |
| `core:window:allow-is-maximized` | `WindowControls.tsx`, `WindowResizeHandles.tsx` |
| `core:window:allow-close` | `WindowControls.tsx` |
| `core:window:allow-destroy` | `src/app-shell/useCloseGuard.ts`: `onCloseRequested` makes the JS API destroy the window, after a clean close or a confirmed discard |
| `opener:allow-open-url` | `src/lib/openExternal.ts` (`http`/`https`/`mailto` only) |
| `dialog:allow-open` | `src/store/repo/lifecycleActions.ts`, `src/features/onboarding/flows/useCloneFlow.ts`, `useInitFlow.ts` |
| `updater:allow-download-and-install` | `src/lib/updater.ts` / `src/lib/api/updater.ts` |
| `process:allow-restart` | `src/lib/updater.ts` (`relaunch`) |

The custom title bar uses Tauri drag regions. Its explicit core-window grants
include `core:window:allow-internal-toggle-maximize` (GL-253), the internal
command Tauri emits when a drag region is double-clicked. This is intentionally
separate from the frontend-invoked `allow-toggle-maximize`; omitting it disables
native title-bar double-click maximize even though the window buttons still work.

`window-state` is registered as a plugin in `lib.rs` and persists geometry
without an extra capability entry here. Do not add `window-state:default`
unless a frontend call site appears.

## Non-negotiable rules

- Secrets stay out of IPC, Zustand, localStorage, Tauri Store JSON, logs, crash
  output, and frontend-accessible plugin state.
- Git and GitHub operations keep the current split: reads use libgit2 where
  appropriate, writes shell out to `git`, and forges go through
  `forge::context()`/`GhProvider`/`gh` (and the matching GitLab / Bitbucket / Origin
  providers). There is no `git/github/` module.
- Do not add a plugin just because it exists in the Tauri catalog. Add it only
  for a concrete GitLane workflow, with scoped capabilities and a ticket.
- Frontend plugin APIs are not a shortcut around the IPC contract. Repo state,
  credentials, subprocesses, filesystem access, and provider logic belong behind
  typed Rust commands and `src/lib/api/*` wrappers.

## Decisions

| Plugin | Decision | GitLane guidance |
| --- | --- | --- |
| Dialog | Installed | Keep. Use for native picker/message UX. Do not use it to bypass typed repo commands. |
| Opener | Installed | Keep. This is the preferred way to open external URLs/files from the frontend. It is deliberately **not** used for worktree paths: opening a repo file by its repo-relative path needs the backend's no-follow worktree guards (`git/worktree_fs.rs`) to resolve the leaf before any OS open, so those go through the typed `open_path_default` command instead (GL-337, `git/write/open_path.rs`). |
| Window State | Installed | Keep. Scope remains window geometry/state only. |
| Updater | Installed | Keep under GL-24. Updates must remain signed and configured in `tauri.conf.json`. |
| Process | Installed | Keep only `process:allow-restart` for updater relaunch. Do not grant `allow-exit` without a product need. |
| Store | Deferred — prefer Rust-owned app-data | Not currently needed: terminal agents already use Rust-owned app-data (`terminal_agents.rs`), the preferred home for durable non-secret app metadata (see the persistence inventory below). Adopt the Store plugin only if a settings migration genuinely needs frontend-written, file-backed storage. Never store tokens, OAuth codes, refresh tokens, keychain handles, or provider credentials. |
| Stronghold | Not adopted — superseded by the `keyring` crate (GL-132) | We evaluated secure-storage options for GitLane-owned provider tokens and chose the `keyring` crate over the Stronghold plugin: it targets the OS-native keychain directly (macOS Security.framework, Windows Credential Manager, Linux Secret Service), is Rust-only with no JS surface, and needs no encrypted vault file to manage. See "Secret-storage posture" below. Revisit Stronghold only if a portable app-managed vault is ever needed. |
| `keyring` crate (not a Tauri plugin) | Installed (GL-132) | Backend-only OS-keychain access for GitLane-owned provider transport tokens (`src-tauri/src/secrets.rs`). keyring 4.x `v1` feature (Keychain / Credential Manager / zbus Secret Service) — no JS package, no capability/permission, no CSP change. Secrets are written/read solely in Rust and reach git via the `GIT_ASKPASS` credential bridge (`src-tauri/src/git/credential_bridge.rs`); they never cross IPC. macOS access to the app's own generic-password items needs no entitlement; an unsigned dev build may prompt once on first read. |
| `ureq` + `sha2` + `getrandom` crates (not Tauri plugins) | Installed (GL-139) | The backend's **first outbound-HTTP dependency**, for native provider OAuth (GitLab device flow / Bitbucket PKCE). Confined to `src-tauri/src/git/oauth/http.rs` behind an `HttpTransport` trait so the flow state machines unit-test against a mock. `ureq` is blocking (fits the existing `blocking()` subprocess pattern) with `default-features = false` + `rustls` (no system-TLS link); `sha2`/`getrandom` back the PKCE challenge and CSRF state. **No CSP change** — this HTTP runs in the Rust process, not the webview (`connect-src` governs only the webview). No JS package, no capability/permission. The Bitbucket flow also binds a transient `127.0.0.1` loopback `TcpListener` to receive the OAuth redirect (dropped on completion/cancel). Tokens/codes/verifiers never cross IPC. |
| `semver` crate (not a Tauri plugin) + a second `ureq` caller | Installed (update-skip-and-changelog) | `list_release_notes` (`src-tauri/src/updater/release_notes.rs`) GETs the public GitHub Releases list through the existing `UreqTransport` (`git::oauth::http`), unauthenticated, to show what an update contains. `semver` orders release tags across channels. It is optional behind the `desktop` feature and was already in the lockfile through `tauri-plugin-updater`. **No CSP change**: the request runs in the Rust process. No JS package, no capability. Release bodies render through `components/ui/Markdown.tsx`, the same sanitizer and link opener as PR bodies. |
| `flate2`, `minisign-verify`, direct `tokio` (not Tauri plugins) | Installed (remote-ssh-repos) | Remote repositories over SSH. All three were already in the lockfile, through Tauri's `png`, the updater plugin and Tauri itself. `flate2` (pure-Rust `miniz_oxide` backend) compresses agent protocol frames over 64 KiB and unpacks the downloaded agent. `minisign-verify` checks the downloaded `gitlane-agent-<target>.gz` against the updater's own public key in `tauri.conf.json` before it is uploaded to a server; it is a `desktop`-only dependency. `tokio` with `rt` + `sync` runs `commands::blocking` and the agent's loop when Tauri's runtime is absent (the `agent` feature). No JS package, no capability or permission, no CSP change: the download and the `ssh` session run in the Rust process. The `agent` feature also drops `tauri`, its plugins, `keyring` and `portable-pty`. |
| `windows-sys` crate (not a Tauri plugin) | Installed, Windows-only (GL-337) | Backend-only `ShellExecuteW` binding (Microsoft's official Win32 bindings) for "Open with Default Application" on a worktree path (`src-tauri/src/git/write/open_path.rs`). Windows has no `open`/`xdg-open` equivalent that is safe to shell out to: routing through `cmd.exe /c start` makes `&`, `|`, and `^` in a filename shell metacharacters, so the path is passed to the API as a wide string instead. Narrow feature set (`Win32_UI_Shell`, `Win32_Foundation`, `Win32_UI_WindowsAndMessaging`) under `[target.'cfg(target_os = "windows")'.dependencies]` — no JS package, no capability/permission, no CSP change. The path is resolved and worktree-guarded in Rust before the call; the frontend only ever passes a repo-relative path. |
| Deep Link | Deferred to GL-50 | Add only when auth callbacks or app links have a concrete flow. Desktop schemes must be configured deliberately; do not reserve schemes speculatively. |
| Single Instance | Installed (GitHub #771; release-only) | Registered first in `src-tauri/src/lib.rs` behind `#[cfg(not(debug_assertions))]` (after askpass and `--help`/`--version` early exits) so `gitlane .` forwards to the running release window on macOS, Linux, and Windows while `bun run tauri dev` stays isolated. Rust-only: no JS package, no capability/permission, no CSP change. Deep Link remains deferred under GL-50. |
| Shell | Avoid | GitLane already shells out from Rust through audited helpers (`run_git`, `run_git_env`, `run_gh`) and PTY code. Do not expose generic frontend process spawning. Use Opener for external URLs. |
| File System | Avoid for frontend; Rust-only by default | Existing Rust commands use `std::fs`/repo path validation where needed. Do not expose broad frontend filesystem APIs for repo files, conflicts, settings, or secrets. |
| Clipboard | Deferred | Add only for explicit native clipboard workflows that cannot use browser clipboard APIs reliably. Never copy secrets automatically. |
| Log | Deferred | Useful for structured diagnostics later, but only with redaction rules first. Logs must not include tokens, OAuth codes, remote auth headers, repo-local secret files, or raw command environments. The one file log today is `frontend-errors.log` in the OS app-log directory: React render errors written by the `report_frontend_error` command (`src-tauri/src/diagnostics.rs`), with URL credentials redacted, each field capped at 16 KiB, and the file capped at 512 KiB, local only. It is not a general logger and does not adopt this plugin. |
| OS Information | Deferred | Add only for product-visible platform behavior that cannot be resolved at build time or in Rust. Do not expose hostname by default. |
| Notification | Deferred | Add only for long-running background operations with user-visible completion/failure UX. Notification bodies must not include secrets or private repo content by default. |
| Autostart | Avoid for now | A git client should not launch at login unless there is an explicit user setting and background value proposition. |
| FS persisted scope | Avoid until FS is justified | Persisted filesystem scopes are unnecessary while frontend FS access is avoided. Revisit only with a concrete scoped FS plugin use case. |

## Transitive crate duplicates

`cargo tree --duplicates` after the `keyring` 4 / `ureq` 3 upgrades. GitLane's direct pins (`sha2 = "0.11"`, `getrandom = "0.4"`, `thiserror = "2"`) each resolve to a single line; the older copies are held by Tauri and cannot be removed here. GitLane-controllable duplicates: none.

| Crate | Versions | Holder of the older line |
| --- | --- | --- |
| `sha2` | 0.11 (GitLane) + **0.10.9** | `tauri-codegen` 2.6.3 |
| `getrandom` | 0.4 (GitLane) + 0.3 (`tauri`) + **0.2.17** | `ring` 0.17.14 → `rustls` 0.23 (ureq / updater TLS) |

## bun audit (chore-audit-cleanup)

Reviewed 2026-09-04. `bun audit` is clean after pinning `browserslist` to `^4.28.7` (GHSA-c83g-rgw3-j3cx / GHSA-73wf-gq98-2v4g, both high, via `eslint-plugin-react-hooks` → `@babel/core`). Recheck in CI's `security` job when `package.json` / `bun.lock` change.

2026-10-21: the `browserslist` and `brace-expansion` overrides were dropped — neither package is
in the tree after the ESLint → oxlint switch removed `eslint-plugin-react-hooks` and ESLint itself.
`bun audit` stays clean.

## Coverage tooling (add-coverage-measurement)

`@vitest/coverage-v8` is a dev dependency, pinned exactly to the installed Vitest version (they
release in lockstep). It has no runtime, bundle, capability or CSP surface. Rust coverage is
not measured: the report-only `cargo-llvm-cov` job was removed. No coverage data leaves CI;
there is no external coverage service.

## TypeScript 7 evaluation (chore-audit-cleanup)

`bunx tsc --noEmit` succeeds on TypeScript 7.0.2. Blocker: `typescript-eslint` 8.69 does not support TS 7.0 ([typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940); ESLint exits with "does not support TS 7.0"). Stay on `typescript ~6.0.3` until typescript-eslint supports TS >=7.1.

Rechecked 2026-10-16: `typescript-eslint` 8.71.2 still declares `typescript >=4.8.4 <6.1.0`, so
the blocker stands. Same day, happy-dom 21.0.3 passed the whole `dom` project (1,737 tests) with
no change to per-file coverage, and replaced 20.14.6.

Resolved 2026-10-21 by replacing ESLint with oxlint (`oxlint.config.ts`), which does not depend on
the `typescript` package. `typescript-eslint` and `eslint-plugin-react-hooks` are gone (taking the
`@babel/core` path noted under bun audit with them), so `typescript` moved to `7.1.0-beta`, pinned
exactly while it is a beta. Under TS 7, `tsc --noEmit` drops from ~15 s to ~1.6 s; the only source
change was one destructured parameter in `src/store/ui.ts` that TS 7 no longer types contextually
through `persist()`. oxlint's `no-restricted-imports` regex has no lookahead, so the store-direction
`repoRequests` exemption is spelled out without one; the `vi.mock("../…")` rule, formerly a
`no-restricted-syntax` selector, is a local JS plugin rule (`scripts/oxlint-plugin-gitlane.js`).
Both linters flagged the same planted violations of every rule before the switch.

## Checklist for adding a plugin

Use this checklist for any future Tauri plugin change:

1. Create or reference a GL ticket that states the product workflow and why a
   native plugin is required.
2. Update Rust dependencies in `src-tauri/Cargo.toml` and JS dependencies in
   `package.json` only when the frontend API is actually needed.
3. Register the plugin in `src-tauri/src/lib.rs`; desktop-only plugins belong
   behind the same style of platform gate as the updater.
4. Add only the required permissions to `src-tauri/capabilities/default.json`.
   Avoid broad defaults when a narrower permission exists.
5. Update `src-tauri/tauri.conf.json` or CSP only when the plugin needs explicit
   config, endpoints, schemes, or external origins.
6. Route domain behavior through typed Rust commands, `src/lib/api/*`, and the
   owning store/hook. Do not call frontend plugin APIs from feature components
   for repo state, credentials, subprocesses, or filesystem access.
7. Add the cheapest useful verification: typecheck/build for code changes,
   targeted tests for logic, and a manual app check for IPC or platform behavior.
8. Update this decision record with the new installed/deferred/avoid decision
   and rationale.

## Persistence inventory and data classification

This table is the inventory of record for what GitLane persists, where, and why —
and the rule for placing **new** data. It pairs with the non-negotiable secret rule
above and the secret-storage posture below.

Categories: **UI preference** (view chrome, no privacy impact), **app metadata**
(non-secret app config/state), **repo metadata** (data about the open repo or its
identity), **account refs** (frontend-safe provider bindings, never tokens), and
**secret** (token/credential material — never persisted by GitLane).

| Stored item | Location | Category | Contents | Sensitivity |
| --- | --- | --- | --- | --- |
| `gitlane.ui` | `localStorage` (Zustand persist) | UI preference | theme/accent, density, language, panel widths, collapsed groups, PR filter/tab, commit avatar style/seed & per-identity avatar seeds | none |
| `gitlane.openPaths`, `gitlane.lastPath` | `localStorage` | repo metadata | absolute paths of opened repos + last repo | low — reveals local filesystem paths on a shared machine |
| `gitlane.repoAccounts` | `localStorage` | account refs | per-repo `{ provider, host, accountId, login }` | low — metadata only, no token |
| `gitlane.repoIdentity` | `localStorage` | repo metadata | cached commit identity (name/email), reconciled against repo-local git config | low — git config is the source of truth; this is a cache |
| `terminal-agents.json` | Tauri app-data dir (Rust-owned) | app metadata | terminal agent command definitions | none |
| `oauth-clients.json` | Tauri app-data dir (Rust-owned) | app metadata | per-host **public** OAuth client ids (GL-139 override) | none — a client id is a public identifier, not a secret |
| repo-local `.git/config` | repo, via `set_repo_identity` | repo metadata | `user.name` / `user.email` / signing | low — git is the source of truth, not a GitLane store |
| window geometry | `tauri-plugin-window-state` | UI preference | main window size/position | none |
| GitHub token / SSO | `gh`-owned (keyring/config) | secret | tokens, refresh/SSO state | **secret — never persisted by GitLane; resolved server-side per operation** |

### Where new data goes

- **UI-only preference** (no privacy or native-behavior impact): `localStorage` via
  the `gitlane.ui` Zustand store is fine.
- **App metadata** that must be durable, file-backed, or that influences
  native/provider behavior: Rust-owned app-data, following `terminal_agents.rs`.
  This is preferred over `localStorage` and over adding the Store plugin. A
  telemetry `installId` and a telemetry enabled/disabled flag, if such a feature is
  ever built, belong here — and disabling telemetry must stop heartbeat requests
  **without** regenerating the `installId`.
- **Repo metadata / account refs**: keep frontend-safe — no token, no machine
  fingerprint. `localStorage` is acceptable; migrate to Rust app-data only if a
  concrete privacy requirement appears (e.g. hiding opened repo paths on shared
  machines).
- **Migrations of stored data** (a renamed key, a reshaped value, a retired preset)
  carry a `remove-after: vX.Y` comment at the shim's definition, and are deleted one
  minor release after that version ships. The current shims are all stamped `v3.0`
  (`grep -rn "remove-after:" src src-tauri/src`). Delete localStorage key shims first and
  legacy account bindings last, since an unmatched binding already fails closed.
  Decided 2026-10-17.
- **Secrets**: never in `localStorage`, Zustand, IPC payloads, app-data JSON, logs,
  or serialized Tauri window/app state. Native credentials, if GitLane ever owns
  them, must be Rust-side in an OS-secure backend (evaluated under GL-49) and must
  not cross IPC — only derived status does. See the secret-storage posture below.

## Secret-storage posture

Current GitLane behavior should remain the default:

- `gh` owns GitHub tokens and SSO state.
- GitLane persists only frontend-safe account refs: provider, host, account id,
  and login.
- Rust resolves tokens immediately before a GitHub operation and passes them to
  child processes through environment variables only for that operation.

Future native-provider work may introduce GitLane-owned secrets, but the storage
rule is stricter than "use a plugin":

1. Decide the native provider contract first (`docs/github-provider-auth-roadmap.md`).
2. Store secrets in a Rust-owned secure backend, evaluated under GL-49.
3. Return only derived status to the frontend: configured, missing, expired,
   needs reauth, or permission failure.
4. Keep token material, refresh tokens, OAuth device codes, and recovery data out
   of JS-visible APIs and persistent JSON stores.

### GL-132 — GitLane-owned provider transport tokens

The foundation for provider auth parity (GL-131 epic) makes GitLane a secret
*owner* for provider accounts it authenticates itself (e.g. a GitLab/Bitbucket
PAT captured in-app), while `gh` remains the GitHub owner. It follows the rule
above:

- **Storage** — the OS keychain via the `keyring` crate, in a GitLane-namespaced
  service (`space.gitlane.provider-token`), keyed by `(provider, host, account
  id)`. Code: `src-tauri/src/secrets.rs` (`SecretStore` trait + `KeyringStore`).
  On macOS, checking that a token still exists matches the item by attributes
  and reads no secret, so it raises no access prompt. That lookup needs
  `keyring-core` (already a dependency of `keyring`) named directly.
- **Use** — a git network op under `providerToken` transport auth points git at
  this binary as its `GIT_ASKPASS` helper; the helper reads the token from the
  keychain in a short-lived child process and answers git's prompt. The token
  lives only in the git↔helper process pair. Code:
  `src-tauri/src/git/credential_bridge.rs`.
- **IPC** — only non-secret handles cross the boundary: the transport ref carries
  a `providerAccountId` locator, and `save_provider_token` receives a token once
  (like `approve_https_credential`) but returns only a `ProviderTokenStatus`
  (`hasToken` presence, never the value).
- **Two distinct verbs** — provider **sign-out** (`delete_provider_token`)
  removes GitLane's own keychain secret; **forget saved HTTPS credential**
  (`reject_https_credential` → `git credential reject`) erases what the user's own
  Git credential helper stored. Neither touches the other's store.
- **Redaction** — surfaced `git`/`gh` errors are scrubbed of URL-embedded
  credentials (`src-tauri/src/redact.rs`) before crossing IPC.

### GL-139 — native provider OAuth sign-in

Builds directly on GL-132: a native OAuth sign-in (GitLab device flow / Bitbucket
PKCE loopback, `src-tauri/src/git/oauth/`) ends by writing the access token into
the *same* keychain via the *same* bridge, so nothing about the storage/use/IPC
posture changes — the token authenticates git without crossing IPC. New surface:

- **Outbound HTTP** — `ureq` (rustls) confined to `oauth/http.rs` behind an
  `HttpTransport` trait; the OAuth secrets (access token, device code, PKCE
  verifier, authorization code) live only inside the module and are never logged,
  returned, or emitted. Redaction wraps every surfaced error.
- **Public client id** — resolved from a compile-time `option_env!` built-in
  overridden by a per-host value in Rust-owned app-data (`oauth-clients.json`).
  Public, not a secret; stored in cleartext by design and **never** in the keychain
  (that is reserved for the token).
- **Loopback** — the Bitbucket PKCE flow binds a transient `127.0.0.1` listener for
  the redirect; it is dropped on completion/cancel. No deep-link scheme is reserved
  (Deep Link stays deferred, GL-50).

## Content Security Policy

`app.security.csp` in `src-tauri/tauri.conf.json` is an explicit allowlist rather
than the previous image-only directive:

```
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline';
img-src 'self' data: https://*.githubusercontent.com;
font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost;
object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
```

Rationale:

- This is defense-in-depth, not a fix for a live sink. Markdown HTML is already
  sanitized (`rehype-sanitize`) and external navigation is centralized in
  `src/lib/openExternal.ts`; the CSP is the browser-enforced backstop if a future
  change introduces an injection sink.
- `script-src 'self'`: the production bundle emits only an external module script;
  there are no inline `<script>` tags. Tauri appends its own nonce/hash for the
  injected IPC bootstrap at compile time, so no `'unsafe-inline'` is needed.
- `style-src 'self'; style-src-attr 'unsafe-inline'`: 127 `style={…}` React
  attributes need inline *attribute* styles. `'unsafe-inline'` on `style-src`
  would also permit injected `<style>` elements; `style-src-attr` is the CSP3
  directive that covers attributes only (Safari 15.4+ / the WKWebView Tauri 2
  embeds on current macOS). `src/components/ui/markdownCsp.test.ts` asserts this
  split. If a future older WebKit build strips attribute styles, revert to
  `style-src 'self' 'unsafe-inline'` and record the WebKit version here.
  xterm.js injects a `<style>` element for cell font-size, ANSI color
  classes, cursor, and selection; that sheet is blocked here on purpose. The
  terminal pane sets `font-size` as a style *attribute* (`TERMINAL_FONT_SIZE`
  in `src/lib/ui.ts`) so glyphs inherit the app's 13px body size instead of
  the 16px browser default, and copies the xterm theme onto the pane as CSS
  custom properties (`applyXtermThemeVars`) that the bundled
  `src/features/terminal/xtermAnsi.css` maps onto `.xterm-fg-N` / `.xterm-bg-N`.
  Do not re-open `style-src` for that.
  `@dnd-kit/dom` (the repository tab strip's drag-and-drop) injects a `<style>`
  element too, holding the rules that place a dragged tab under the pointer,
  hide its placeholder and suspend text selection. Blocked, the dragged tab sat
  at the popover default in the window's top-left corner with a visible copy
  left in the strip, in the app only: `vite dev` in a browser sends no CSP. The
  rules ship as `src/components/chrome/repo-tabs/dndFeedback.css`, imported from
  `App.css` after Tailwind. dnd-kit still writes the positions as `--dnd-*`
  style *attributes*, which `style-src-attr` allows. Its core `StyleInjector`
  can't be removed, so the app still logs one CSP violation for the blocked
  sheet when a drag starts; that is expected. `dndFeedback.test.ts` fails if a
  dnd-kit upgrade renames an attribute or property the copy reads. Do not
  re-open `style-src` for that either.
- `connect-src 'self' ipc: http://ipc.localhost`: the IPC bridge endpoints Tauri
  needs.
- `img-src 'self' data: https://*.githubusercontent.com`: the same host set as
  `isTrustedImageHost` in `src/components/ui/Markdown.tsx`. `asset:` /
  `https://asset.localhost` were unused (`convertFileSrc` has no callers) and
  were removed. `img.shields.io` stays off the list — priority badges render as
  a local chip, never as `<img>`. The markdown renderer and this string are
  bound by `markdownCsp.test.ts`.
- `object-src/base-uri/frame-ancestors/form-action` are locked down because the
  app uses none of them.

## IPC boundary validation (GL-57)

The `lib/api/*` wrappers historically blind-cast `invoke<T>(...) as T` with no
runtime check, so a serde-struct ↔ TS-interface drift (a renamed field, a new
nullable, a changed shape) compiled clean on both sides and failed only at runtime
in front of a user. GL-55's audit flagged this as the single load-bearing risk in
the architecture.

**Decision: approach A — runtime schema validation at the seam — using `zod`.**

- **New dependency:** `zod` (runtime `dependencies`). It is a pure-TS validation
  library: no native capability, no Tauri plugin, no storage, no subprocess, and it
  never touches secrets — so it sits outside the native-plugin allow/defer/avoid
  matrix above, but is recorded here because every JS dependency is logged in this
  file (see `AGENTS.md`).
- **What it does:** `lib/api/schemas.ts` holds zod schemas for the high-traffic /
  highest-risk responses, and `lib/api/validate.ts` parses each `invoke` result
  through its schema, throwing a named `IpcValidationError` (command + offending
  field paths) at the boundary instead of letting an `undefined` access crash a
  component deep in the tree. These errors are contained by the feature error
  boundaries from GL-56.
- **Covered commands:** `commit_graph`, `working_changes`, `file_diff` (plus the
  `commit_file_diff` / `diff_range_file` / `selection_diff_file` /
  `compare_file_diff` variants that share the `FileDiff` shape), and every GitHub
  read: `pull_request_detail`, `github_accounts`, `list_pull_requests`,
  `pull_request_checks`, `pull_request_commits`, `pull_request_diff`,
  and `pull_request_review_threads` (GL-122 follow-up). GitHub write commands
  return gh's plain string output and are not schema-validated. Extend coverage
  to a new command by adding its schema and parsing the result in the wrapper.
- **Type source of truth:** the zod schemas in `src/lib/api/schemas/` define both the
  runtime check and the public type (`z.infer`), and carry the field docs. This reverses
  the original decision to keep hand-written interfaces as the type source of truth, held
  to the schemas by a compile-time equality guard: every shape was written twice, and the
  guard only compared the two TypeScript copies, never the Rust struct.

**Why not approach B (codegen TS from Rust via `ts-rs`/`specta`):** B removes the
TS↔Rust drift at the source but adds Rust derive macros across `git/types/` plus a
generation step in the build, and — crucially — does **not** validate the runtime
payload shape, which is the actual user-facing failure mode here. A is self-contained
on the TS side, directly testable in the existing vitest harness, and pairs with the
GL-56 boundaries. B stays a complementary future option (B closes drift at compile
time; A guards the runtime shape); it is not required now.

## Multilanguage / i18n runtime (GitHub #680)

- **New dependencies:** `i18next` and `react-i18next` (runtime `dependencies`). Pure JS/TS
  localization libraries: no Rust crate, no Tauri plugin, no capability/permission grant,
  no subprocess, and no secret access.
- **No CSP change:** All shipped translation catalogs (`src/lib/i18n/locales/`) are bundled
  locally by Vite (synchronous English fallback, lazy local Vite chunks for non-English
  locales such as `zh-CN`). No runtime network fetch or backend plugin is used.
- **Persistence:** The user's interface language preference (`"system"` default, or a
  supported locale tag such as `"en"` or `"zh-CN"`) is stored as `language` inside the
  existing `gitlane.ui` Zustand persisted UI preferences in `localStorage` (UI preference,
  zero sensitivity — never a secret).

## Native OS window drag-and-drop (GitHub #717)

- **Config change:** `src-tauri/tauri.conf.json` sets `dragDropEnabled: true` on the main
  window so OS-level folder drops from Finder/Explorer reach the frontend through
  `getCurrentWebview().onDragDropEvent(...)` (`src/hooks/useOsFolderDrop.ts`). No new
  Tauri plugin, capability permission, or CSP entry is required.
- **Internal DnD coexistence:** Enabling native drag-and-drop disables HTML5 `dataTransfer`
  drag-and-drop inside the webview on Windows and Linux. `RepoTabStrip` already uses
  `@dnd-kit/react` pointer sensors; branch ref drag-and-drop (`src/hooks/branchRefDragProps.ts`
  + `src/hooks/branchPointerDrag.ts` + `src/lib/branchDragTargets.ts`) uses pointer events
  and declarative `[data-branch-drop-target]` attributes instead of HTML5 DnD so both
  OS drops and in-app drags work identically across platforms.

## Local procedural commit avatars (GitHub #747)

- **New dependencies:** `@dicebear/core` (MIT; imported exclusively via `@dicebear/core/lite`)
  and `@dicebear/styles` (only the curated CC0 1.0 Public Domain subset: `thumbs`,
  `pixel-art`, `identicon`, `shapes`, `rings`, `glass`, `lorelei`). Pure JS/TS SVG
  generators: no Rust crate, no Tauri plugin, no capability/permission grant, no
  subprocess, no network requests, and no disk cache.
- **Closed-registry safety invariant for `/lite`:** `@dicebear/core/lite` omits runtime
  JSON-schema validation to stay lightweight. Style definitions MUST remain strictly
  restricted to the 7 build-time-bundled static `@dicebear/styles/*.json` imports in
  `src/lib/dicebearAvatar.ts` — never user-supplied or fetched JSON. Generated SVG
  `data:image/svg+xml` URIs are rendered exclusively via `<img src>` and
  `HTMLImageElement.src` (never `dangerouslySetInnerHTML`).
- **No CSP change:** `src-tauri/tauri.conf.json` already allows `img-src 'self' data:`.
  Both `@dicebear/core/lite` (`vendor-dicebear`) and each individual CC0 style JSON
  split into lazy async chunks so startup pays zero DiceBear cost under the default
  `"initials"` style.
- **Persistence:** `commitAvatarStyle` (`"initials"` default), `commitAvatarSeed` (`""`
  default), and `identityAvatarSeeds` (`Record<string, string>`, keyed by normalized
  email, `{}` default) are stored inside the existing `gitlane.ui` Zustand persisted UI
  preferences in `localStorage` (UI preference, zero sensitivity — never a secret).

## Follow-up work

- GL-47: audit Tauri v2 plugins against this decision record.
- GL-48: define app-data and secret-storage rules for settings/native auth —
  addressed by the persistence inventory and classification table above.
- GL-49: spike secure native credential storage for a future native GitHub provider.
- GL-50: evaluate deep-link and single-instance support for auth and app links.
- GL-51: keep the architecture rules linked to this allow/defer/avoid record.
- GL-57: validate the IPC boundary at the `lib/api` seam (zod, approach A) — done;
  Rust→TS codegen (ts-rs/specta) remains an optional compile-time complement.
