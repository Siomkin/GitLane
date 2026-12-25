# Architecture Rules

The rules to follow when adding functionality to GitLane, so the codebase stays
consistent and avoids architecture drift. `AGENTS.md` and `docs/architecture/` explain *how
the system is shaped*; these rules are the *checklist you apply while coding*.

This file holds the **cross-cutting contract both processes must honor**. The
side-specific rules live in two siblings — read the one(s) your change touches:

- **[architecture-rules-rust.md](architecture-rules-rust.md)** — the Rust core
  (`src-tauri/`): commands, the read/write/`gh` engines, threading, errors, secrets.
- **[architecture-rules-react.md](architecture-rules-react.md)** — the React frontend
  (`src/`): Zustand stores, components, styling, and **SOLID / module decomposition**.

> **Golden rule:** every change must look like it was written by the person who wrote
> the surrounding code. Match the existing module's structure, naming, comment density,
> and error style before you add anything new. When in doubt, copy the nearest existing
> example rather than inventing a new pattern.

---

## 1. The IPC contract is sacred — change all four layers together

Adding or changing a command means editing **all four**, in this order, and verifying
they agree:

1. **Impl** — the real work in the right module under `src-tauri/src/git/`
   (`read.rs` + `read/`, `status.rs` + `status/`, `conflicts.rs` + `conflicts/`,
   and `graph.rs` + `graph/` for reads; `write/` for real-`git` operations; the
   `forge/` directory for the providers; `oauth/` for native provider OAuth). A module that outgrows one file becomes a
   facade over focused submodules rather than a longer file — see GL-341. These expose free functions that take a
   `path: &str` and return `Result<_, String>` or `Result<_, git2::Error>`; the command
   layer converts either into the one IPC error type, `CommandError` (`kind` + `message`
   + optional `code`/`detail`/`hook`/`path`) — see architecture-rules-rust.md §4 and the
   `ipc/commands` spec. Impl functions never build a `CommandError` themselves.

   **The write layer has no re-export facade (GL-356).** Callers name the owner —
   `git::write::branches::create_branch`, not `git::write::create_branch`. Still four
   edits, not five — see architecture-rules-rust.md §1.
2. **Command + registration** — the `pub` `#[tauri::command]` fn in its domain module
   under `src-tauri/src/commands/` (GL-360) **and** its path-qualified line in
   `src-tauri/src/lib.rs`'s `tauri::generate_handler![…]`. Forgetting the handler entry
   is the #1 "command not found" bug. Non-git commands stay here too:
   `src-tauri/src/commands/updater.rs` owns `check_update_on_channel`; `crate::updater`
   is the plugin wrapper, not a command module. Registration is guarded by
   `src-tauri/src/commands/registration_tests/`
   (`src-tauri/src/commands/registration_tests/thread_placement.rs`,
   `src-tauri/src/commands/registration_tests/signatures.rs`,
   `src-tauri/src/commands/registration_tests/secret_paths.rs`,
   `src-tauri/src/commands/registration_tests/argument_names.rs`,
   `src-tauri/src/commands/registration_tests/runtime.rs`).
3. **Types** — `src-tauri/src/git/types.rs`: any struct returned to the frontend, with
   `#[derive(Debug, Clone, Serialize)]` + `#[serde(rename_all = "camelCase")]`. IPC input
   structs also derive `Deserialize` and use the same casing. The declarations live in
   per-domain modules under `types/` (`graph`, `repo`, `refs`, `worktree`, `status`,
   `diff`, `files`, `preview`, `conflicts`, `auth`, `forge`) and are re-exported flat from
   the facade, so callers always write `crate::git::types::Foo` (GL-341).
4. **TS wrapper + schema** — `src/lib/api/`: a typed
   `invoke<T>("command_name", { … })` wrapper on the matching `*Api` object, plus the
   zod schema mirroring the Rust struct, whose `z.infer` is the public type. The git half mirrors the backend's own shape
   (GL-341): `git.ts` is a facade over `git/types.ts` (itself a facade over per-domain
   modules under `git/types/`, mirroring the Rust `git/types/` split) and one wrapper
   module per **owning command module** — `src/lib/api/git/<name>.ts` wraps exactly the commands
   declared in `commands/<name>.rs`. Flat wrappers: `src/lib/api/github.ts`,
   `src/lib/api/providers.ts`, `src/lib/api/terminal.ts`, `src/lib/api/updater.ts`.
   Wire shapes, with their field docs, live in `src/lib/api/schemas/`; the type modules
   alias them (`export type Foo = z.infer<typeof fooSchema>`) and wrappers check responses
   with `parse` from `src/lib/api/validate.ts`. The `registration_tests` guard walks
   `src/lib/api/` recursively, so a wrapper in a subdirectory is still checked.

**Rules:**
- Rust params are `snake_case`; the JS call passes `camelCase`; Tauri converts. The
  `api/*.ts` wrapper is the **only** place that mapping is spelled out (e.g. `authorName`
  → `{ name: authorName }`), never elsewhere.
- A new `serde` field **must** have a matching zod schema field, and vice versa; the TS type
  follows from the schema. No build step checks this — a mismatch only shows up at runtime,
  as an `IpcValidationError` or a silently stripped field — so keep them in lockstep.
- Never call `invoke()` from a component. Always go through an `api/*.ts` wrapper.

### Remote repositories (remote-ssh-repos)

A repository can be opened as `ssh://[user@]host[:port]/abs/path`. Its commands run
on that host in `gitlane-agent`, the same git core built with
`--no-default-features --features agent`. Every command therefore has a fifth,
smaller obligation:

- **Classify it.** It belongs in exactly one of two lists:
  - the agent table in `src-tauri/src/agent/dispatch.rs`: it reads or writes the
    repository, so it can run on the host;
  - `LOCAL_ONLY` in `src-tauri/src/commands/registration_tests/remote_split.rs`:
    it acts on this computer (keychain, accounts, terminal, OS openers, app
    settings), needs a forge session, or writes through the file workspace.

  `remote_split.rs` fails on a command in both lists or in neither. It also fails
  when a table entry's parameters differ from the fn signature, because the
  table calls command fns positionally.
- **Keep remote-capable commands headless.** Use
  `#[cfg_attr(feature = "desktop", tauri::command)]` and take no `AppHandle` or
  `State`. A command that must stream progress gets a hand-written agent entry
  with a `Progress` sink, as the worktree hand-off does.
- **Routing.** `invoke()` sends any call whose `path`/`worktreePath` is a locator
  to `remote_invoke`. A wrapper whose result carries repository or worktree paths
  turns them back into locators with `withLocator`, as `openRepo` and
  `listWorktrees` do. A local-only command that reaches the host itself takes
  the locator as `locator`, never `path`/`worktreePath`, so it is not routed.
  Examples are `remote_connect`, `test_ssh_connection` and `pty_spawn_remote`.
- **Errors.** A local-only command called with a remote locator as its
  repository rejects with `kind: "unsupportedOnRemote"`. A host that can't be reached rejects with
  `kind: "remoteUnavailable"`, whose `code` is one of `sshAuthRequired`,
  `sshHostKey`, `unreachable`, `disconnected`, `unsupportedPlatform` or
  `agentInstall`.
- **Secrets.** No secret ever reaches the host. The two secret-carrying commands
  are local-only, and `auth`/`remoteAccounts` arguments are stripped on both
  sides.

---

## 2. Read/write split — pick the right engine, never mix

The central design decision. Before writing a backend function, decide which it is:

| Operation | Engine | Module | Sync/async |
|-----------|--------|--------|-----------|
| Read repo state (summary, branches, status, diffs, conflicts) | **libgit2** (`git2`) | `read.rs` + `read/`, `status.rs` + `status/`, `conflicts.rs` + `conflicts/` | **sync** command |
| Build the potentially large commit graph | **libgit2** (`git2`) | `graph.rs` + `graph/` | **async** + `blocking()` |
| Mutate the repo (checkout, branch, merge, rebase, reset, stage, commit, stash, pull, push) | **shell out to `git`** | `write/<module>.rs` | **async** + `blocking()` |
| Forge accounts / PRs / checks | **`forge::context()` → `GithubProvider` → provider CLI/REST** | `forge/` | **async** + `blocking()` |

The split is "can libgit2 do it?", not literally "read vs write". A few **read-shaped**
commands still shell out to `git` because libgit2 doesn't cover them well — `list_worktrees`
and `list_stashes` live in the write layer (`write/worktrees.rs` and
`write/stashes.rs`) and are therefore `async` + `blocking()`, returning structs like
any read. The engine dictates sync-vs-async, not the read/write label.

- **Do not reimplement write operations with libgit2.** The CLI honours hooks, credential
  helpers, `.gitconfig`, signing, and conflict machinery; libgit2 reimplements those only
  partially. `git2` is built `default-features = false` — clone/fetch/push aren't even
  available there.
- Most reads remain synchronous. `commit_graph` is the measured exception: it opens the
  non-`Send` repository inside `blocking()` so ref collection/revwalk/layout cannot freeze
  the webview on large histories.
- Reads return rich serializable structs; writes return the raw combined stdout/stderr
  `String` so the UI can surface git's own message verbatim.
- Forge PR/API commands must enter through `forge::context()`, which resolves the provider
  and the authorised `GithubContext` in one step; the command then calls the returned
  `GithubProvider` directly. The optional account argument is
  a frontend-safe account ref (`provider`, `host`, `accountId`, `login`), never a token. The
  provider resolves tokens immediately before use and validates repository/account host
  compatibility before PR operations.
- Git transport auth (clone/fetch/pull/push/tag/delete-remote) uses `GitTransportAuthRef`,
  never provider tokens. GitHub may inject a `gh auth git-credential` helper pinned to the
  bound login: gh's helper answers only for its active account, so the helper resolves that
  login's token itself and exports it to the `gh` child only — never to git's env and
  never via `gh auth switch`. GitLab/Bitbucket/Azure/
  Cursor Origin and other HTTPS remotes use URL usernames plus the user's configured git
  credential helper / GCM. SSH remotes use SSH keys. Never inject `gh` credentials for an
  Origin remote.
- Hooks are trusted user code that can reach git's configured credential route. A token held
  by GitLane must not appear as a value in the environment or argv of git or a hook, but a
  hook inherits git's `-c` helpers and askpass settings, including the broker's endpoint and
  nonce, and can use them while the command runs. Don't claim a transport mode hides
  credentials from hooks.
- The explicit HTTPS credential setup flow may receive a token/password once and must pass it
  directly to `git credential approve`. GitLane must not persist it in app state, localStorage,
  logs, or command errors.
- Use `git/forge.rs` for remote forge detection. Do not infer Bitbucket/GitLab/Azure/Gitea
  support from the GitHub provider boundary; unsupported forges should fail explicitly until
  their own provider contract is implemented. Cursor Origin is implemented by `OriginProvider`:
  all subprocesses cross the single `run_origin` boundary, structured reads use documented
  `origin api` JSON, and credentials stay in the Origin CLI session.
- Non-GitHub provider auth status lives in `auth_providers.rs` and Settings only. It must not
  return tokens; each forge needs its own provider implementation before it appears in PR
  workflows. Basic git transport auth still works through Git's credential helpers.

### Tauri plugin allowlist

Native platform dependencies are governed by
[`docs/tauri-plugin-decisions.md`](../tauri-plugin-decisions.md). Before adding or changing a
Tauri plugin, JS package, capability permission, CSP/config entry, or frontend plugin API call,
check that decision record and update it in the same change. It is the single detailed source
for installed plugins, avoided `shell`/broad `fs` access, non-secret Store use, and deferred
native secret storage.

The how (the `run_git`/`run_gh` helpers, threading, `Repository`-is-not-`Send`) is in
[architecture-rules-rust.md](architecture-rules-rust.md).

---

## 3. Definition of done — run before every commit

Run the gates for the side(s) you changed (each command below already covers its cheaper
subset, so skip redundant `bun check` before `bun run build`, `bun run test` before
`bun run test:coverage`, and `cargo check` before `cargo clippy --all-targets`):

```bash
# Frontend changes (src/)
bun run lint                      # oxlint: the load-bearing import boundaries (GL-58)
bun run cycles                    # runtime import-cycle ratchet
bun run build                     # runs bun check (typecheck) + vite build
bun run test:coverage && bun run coverage   # full Vitest suite (node + dom) + per-file coverage ratchet

# Rust changes (src-tauri/)
(cd src-tauri && cargo fmt --all -- --check)
(cd src-tauri && cargo clippy --all-targets --all-features -- -D warnings)
(cd src-tauri && cargo clippy --all-targets --no-default-features --features agent -- -D warnings)
(cd src-tauri && cargo test --lib)                                         # desktop unit + smoke tests
(cd src-tauri && cargo test --no-default-features --features agent --lib -- agent:: commands:: secrets::)

# Either side
bun run sizes                     # §4a ratchet: no *new* file over 400 (1 200 for tests), none grew
```

During fast iteration, use `bun check`, filtered `bunx vitest run <file>`, or
`cargo test --lib <filter>` instead of the full pre-commit suite.

- **A change with an unticked manual task is not done.** Don't archive an OpenSpec change
  while one of its `bun run tauri dev` checks is unticked. Run it, or, with the user's
  agreement, move it to [`docs/manual-verification-backlog.md`](../manual-verification-backlog.md),
  which groups the outstanding checks by setup.

- **`bun run coverage`** (`scripts/check-coverage.mjs`, after `bun run test:coverage`) is the
  per-file line-coverage ratchet: a file may not drop below its entry in
  `scripts/coverage-baseline.json`, and a file the baseline has never seen needs 60 %. Record an
  improvement, or accept a drop deliberately, with `bun run coverage:update`. A moved file
  needs its baseline key renamed in the same change.

- **`bun run sizes`** (`scripts/check-file-sizes.mjs`) scores every tracked source under `src/` and `src-tauri/src/`, including top-level files (`lib.rs`, `App.tsx`). A `**` pathspec without `:(glob)` skips those files; the listing uses recursive `*` instead.

- **`bun run lint` mechanically enforces the Tier-1 import invariants** — raw
  `invoke()` only in `src/lib/api/*` (Rule 1), the `api` object confined to stores /
  `lib/api` / documented session-or-probe boundaries, and `components/ui/*` purity
  (architecture-rules-react.md §2). The rules are encoded in `oxlint.config.ts`; CI
  runs it in the frontend job. A legitimate boundary exception is an explicit
  `// eslint-disable-next-line no-restricted-imports -- <reason>` at the import, never
  a silent one.

- For an IPC change, re-verify all four layers of Rule 1 agree (Rust fn ↔ handler entry ↔
  types ↔ TS wrapper/schema).
- **The typechecks do not catch IPC wiring.** The command name is a string on both sides,
  so a forgotten `generate_handler!` entry or a name mismatch between `invoke("…")` and the
  Rust fn compiles clean and fails only at runtime. After any IPC change, **launch the app
  (`bun run tauri dev`) and actually exercise the new command** — green typechecks alone
  don't prove the wire is connected.
- The suite covers a lot but **cannot prove the wire is connected end to end**. The
  source-text audits in `src-tauri/src/commands/registration_tests/` catch the common
  wiring slips — a command missing from `generate_handler!`
  (`src-tauri/src/commands/registration_tests/signatures.rs`), an
  `invoke("…")` naming a command that does not exist, a parameter renamed on one side
  only (`src-tauri/src/commands/registration_tests/argument_names.rs`), a secret-bearing
  command outside the two-name allowlist
  (`src-tauri/src/commands/registration_tests/secret_paths.rs`), and a command declared
  sync that should be async
  (`src-tauri/src/commands/registration_tests/thread_placement.rs`). Residual **arg-name drift** still slips through:
  `Option<T>` parameters are exempt (omitting them is how JS spells `None`), and
  Tauri-injected types (`AppHandle`, `State`, `Window`, `Channel`) are never sent by
  the frontend, so renaming an optional field on one side still compiles. A fourth
  audit (`src-tauri/src/commands/registration_tests/runtime.rs`) invokes the state-bound commands over `tauri::test`'s mock IPC,
  but only a subset: 22 commands take `tauri::AppHandle` (= `AppHandle<Wry>`), which
  does not satisfy `CommandArg<MockRuntime>`, so the real handler list cannot boot
  against the mock runtime without making the command layer generic over `R`. Anything
  those audits miss still fails at runtime, so the in-app check above stands.
- After editing these rules (or `AGENTS.md` / `docs/architecture/`), **verify quoted paths resolve**: every
  backtick-quoted `*.ts` / `*.tsx` / `*.rs` / `*.md` / `*.json` / `*.toml` path in the
  touched file must exist on disk. Nothing in CI checks this yet.

### The smoke end-to-end path

`src-tauri/src/smoke.rs` opens a fixture repository, stages a file, commits it, and reads
the graph back — every step through the real IPC boundary. It is the only test that does;
everywhere else the frontend mocks `invoke` and the Rust tests call implementation
functions directly, so neither notices a command registered under a different name or a
payload that serializes differently than it deserializes.

- **`tauri::test`, not WebDriver.** Both were considered. `tauri-driver` + WebDriver would
  additionally cover the webview, but needs `webkit2gtk-driver` on the Linux runner, is
  unverified on macOS, and puts browser automation and its flakiness in every CI run.
  `tauri::test` needs no display server, rides the existing `cargo test`, and finishes in
  under a second.
- **It cannot use the real handler list.** `generate_handler!` is all-or-nothing, and 22
  commands take `tauri::AppHandle` (= `AppHandle<Wry>`), which does not satisfy
  `CommandArg<MockRuntime>`. The smoke path therefore registers the commands it needs.
  Making the whole command layer generic over `R: Runtime` is what would lift that.
- It runs behind the `rust` path filter as its own CI step in `rust-tests`, so a
  broken wire is distinguishable at a glance from a broken function.

### CI platform coverage

- **Linux is the PR gate.** `frontend`, `rust-tests` and `rust-agent` run in parallel
  on the always-on self-hosted Linux runners carrying the `gitlane-heavy` label (the
  20-core box; the small jobs stay on the 6-core VPS runners) and must pass. Untrusted
  PRs fall back to GitHub-hosted `ubuntu-latest`. CodeQL scans Rust on pushes to
  `latest` and weekly, not on PRs. There is no macOS lane on pull requests: the
  self-hosted Mac runners are started by hand for releases (`release.yml`) and are
  offline most of the time, so a PR job on that label sits pending instead of
  reporting.
- **`#[cfg(target_os = "macos")]` code is not exercised in CI.** The `lib.rs` menu,
  `shell.rs`'s opener, and the apple-native keyring run locally and in the release
  build, not under `cargo test` on Linux. Do not add advisory Mac jobs to PR CI to
  close that gap — GitHub-hosted `macos-14` bills minutes at 10x on a private
  repository.
- Commits are GPG-signed with the repo's pinned identity (see `CLAUDE.local.md`). When a
  GitHub issue exists, reference its number (`#123`) in the commit message and PR title.
- Commit messages and PR titles use short human summaries. With a GitHub issue, put the
  number last: `fix(graph): Persist graph width per repository (#123)`, and add `Closes #123`
  to the PR description. Without one, omit the number.
  The same typed style is allowed when useful, e.g. `docs(rules): Document commit and PR
  title style`.
- For non-trivial changes, include a commit body / PR description that explains what changed,
  why, and how it was validated, matching the practical style of the surrounding history.

---

## 4. Anti-patterns — do not do these

**Cross-process / Rust**
- ❌ `invoke()` inside a React component, or `fetch`/git logic in a component.
- ❌ Reimplementing a write with libgit2, or spawning `git`/`gh` outside the `run_*` helpers.
- ❌ Calling `gh` module internals directly from Tauri commands, or calling a `GithubProvider`
  method with a `GithubContext` that did not come from `forge::context()`.
- ❌ A sync Tauri command that shells out (freezes the UI).
- ❌ Caching/threading a `git2::Repository` across calls.
- ❌ Returning, logging, storing, or surfacing a token (or any secret) across the IPC boundary.
  Exactly three commands may receive a user-entered secret: `approve_https_credential` (pipe
  it to `git credential approve`), `save_provider_token` (write it to the OS keychain) and
  `answer_ssh_prompt` (hand it to the waiting `ssh` askpass helper).
- ❌ Adding a zod schema field with no matching `serde` field (or vice versa).
- ❌ Layout/positioning math in the frontend instead of `graph.rs`.

**Frontend**
- ❌ Cross-store reactive subscriptions; dumping unrelated state into a store.
- ❌ Domain-aware components under `components/ui/`; hardcoded colors instead of tokens/`cn()`.
- ❌ Landing a file over the size ceiling (architecture-rules-react.md §4a / -rust.md §6),
  whatever the "it's one concern" argument — but equally ❌ chopping one at the line number
  instead of at a seam, or extracting a one-off into a "reusable" abstraction.
- ❌ A container that holds its own rows, its own hook, and its own mapping helpers instead of
  a folder module (`rows/` + `use*.ts` + `*Model.ts` + `index.ts`).

**Always**
- ❌ Committing without `bun check` + `cargo check` green (and an in-app check for IPC changes).
