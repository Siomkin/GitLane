# Design: Remote Context Menu & HTTPS ⇄ SSH Switching (#817)

## Context

See `proposal.md` for motivation and scope. GitLane already implements Repository settings → Remotes (`src/components/chrome/repo-settings/remotes-panel/`), exclusive context menus (`src/store/ui/menus.ts` + `src/app-shell/AppOverlays.tsx`), Tree-mode ref grouping (`src/components/navigation/branch-navigator/refTree.ts`), and `SegmentedControl` (`src/components/ui/SegmentedControl.tsx`).

### Engine & IPC Boundary
- **Reads:** `libgit2` via existing `list_remotes` (`src-tauri/src/git/read/remotes.rs`), which redacts credentials via `redact_url_credentials`.
- **Writes:** Real `git` CLI via existing `add_remote`, `set_remote_url`, `set_remote_forge_config`, and `remove_remote` (`src-tauri/src/git/write/remotes/config.rs`).
- **IPC contract:** Unchanged (zero new commands, types, or `api/*.ts` wrappers). Only `src-tauri/src/git/write/operands.rs` gains a small defense-in-depth check in `ensure_url_has_no_credentials` rejecting redacted `***` placeholders.
- **Dependencies:** Zero new JS or Rust dependencies (`docs/tauri-plugin-decisions.md` unaffected).

## Goals / Non-Goals

**Goals:**
- Surface remote-level actions from Tree-mode remote folders, remote branch rows, graph remote pills, and navigator headers/empty state without duplicating `RemoteEditor` or `AddRemoteForm`.
- Provide deterministic, well-tested HTTPS ⇄ SSH protocol conversion covering ports, `.git` suffix preservation, IPv6, and self-hosted Gitea/Forgejo subpaths.
- Guarantee redacted `***` URLs cannot be copied, converted, or written back to `.git/config`.
- Respect the 400-line file-size ceiling (`bun run sizes`) and strict frontend import boundaries (`bun run lint`, `bun run cycles`).

**Non-Goals:**
- Separate `pushurl` editing or multi-pushurl editing.
- Synthetic navigator rows for configured remotes that have no remote-tracking branches.
- Network probing to guess non-standard SSH ports.

## Decisions

### 1. Store Ownership & One-Shot Deep-Link Intent
- **Stores touched:**
  - `src/store/ui/menus.ts`: Add `MenuKind.Remote = "remote"`, `RemoteMenu` (`{ x, y, remote: string }`), `OpenMenu` union member, and `remoteMenuOf` selector (re-exported via `src/store/ui/exports.ts` → `src/store/ui.ts`).
  - `src/store/ui/windows.ts` & `src/store/ui.ts`: Add transient `RepoSettingsRemotesIntent = { kind: "edit"; remote: string } | { kind: "add" } | null`, `repoSettingsRemotesIntent` state, `clearRepoSettingsRemotesIntent`, and optional second parameter `target?: RepoSettingsRemotesIntent` on `openRepoSettings(section?, target?)`. Clear `repoSettingsRemotesIntent` in `closeRepoSettings` and `resetRepoScopedWindows`, add `"repoSettingsRemotesIntent"` to `RepoSwitchReset` in `src/store/ui.ts`, and re-export `RepoSettingsRemotesIntent` from `src/store/ui/exports.ts`. When `openRepoSettings` is invoked, clear both `menu: null` and `navOpen: false` (passing `Pick<MenuSlice, "menu"> & Pick<NavigatorSlice, "navOpen">` to `createWindowsSlice`) so the floating navigator overlay never stays mounted behind `RepoSettingsModal` intercepting Escape; also add `overlayOpenWindows(s)` to `navOverlayBlocking` in `BranchNavigatorOverlay.tsx` as defense in depth.
  - `src/store/repoRemoteActions.ts`:
    - On `saveRemoteConfig`: snapshot whether the edited remote is the default remote and its effective host/path/forge before saving. When the default remote's effective host, path, or forge config changes, call `usePulls.getState().reset()` (wiping `pullRequests`, `prResources`, `prStackBadges`, `prStacks`, `prsFetchedAt`, and orphaning in-flight detail loads), then `await get().listRemotes()` and `await get().refresh()` so `forge` is current before the post-refresh PR reload runs (avoiding both the stale-`forge` race on unawaited `refresh()` and the `quiet && prsFetchedAt != null` stale-list swallow on fetch error).
    - Consolidate `removeRemote` orchestration into one store action in `repoRemoteActions.ts` (`api.removeRemote` → repo-session guard → `usePulls.getState().reset()` when the removed remote was the default remote → `await listRemotes()` → `await refresh()`), consumed by both `RemotesPanel` and `RemoteContextMenu` so neither component duplicates refresh or repo-switch guard logic.
- **Why this over local callback / URL hash / new store:** Matches the existing `identitiesIntent`, `accountsConnectIntent`, and `cliLauncherIntent` pattern in `src/store/ui/settings.ts` without widening `useRepo` or inventing a service layer.
- **Mount & scroll coordination:** `RemotesPanel` starts with `loading = true` and renders rows only after `listRemotes()` settles, while `RepoSettingsModal` runs `remotesRef.current?.scrollIntoView` on `[open, section]`. `RemotesPanel` consumes `repoSettingsRemotesIntent` in an effect gated on `!loading && !error`, lifting `editingRemote: string | null` and `addFormOpen: boolean` into `RemotesPanel` (controlled props on `RemoteRow` and `AddRemoteForm`), setting a pending scroll target, and calling `clearRepoSettingsRemotesIntent()`. A follow-up effect scrolls the targeted row/form ref into view *after* the expanded editor/form commits so the full editor (including Save) is visible rather than clipped below the fold. If the targeted remote is absent after load, clear the intent quietly.

### 2. Tree-Mode Remote Folder Ownership (`TreeGroupRow` + `refTree.ts`)
- **Problem:** Remote names may contain `/` (e.g. `team/upstream`), and `flattenRefTree` collapses single-child folder chains (so a remote `origin` whose only branches are `origin/feature/a` and `origin/feature/b` renders as a single top-level group `origin/feature`). Meanwhile, a nested subfolder `feature` inside `origin` (when `origin/main` also exists) should not impersonate the remote root.
- **Design:**
  - Thread `remote?: string | null` from `BranchInfo.remote` onto `NavRefItem` (`useNavigatorSections.ts`).
  - During `buildRefTree` / `flattenRefTree` (`refTree.ts`), compute `commonRemote: string | null` for each `RefTreeNode` (the single non-null `remote` shared by all descendant leaves, or `null` if leaves disagree or any leaf has `remote == null`).
  - In `flattenRefTree`'s recursive walker, initialize `parentGroupRemote = null` at the synthetic tree root (never `tree.commonRemote`, which equals `"origin"` in every single-remote repo!) and pass `emittedGroupRemote` down only from emitted group rows. Attach `remoteOwner: string | null` onto `NavItemKind.Group` only when `rowKind === RowKind.Remote`, `dir.commonRemote !== null`, `parentGroupRemote !== dir.commonRemote` (so nested subfolders like `origin/feature` beneath `origin` get `remoteOwner: null`), and the remote exists in `useRepo.remotes`. (Prefix-overlapping remote names such as `origin` + `origin/mirror` fail closed on the shared `origin` folder while `origin/mirror` still resolves cleanly.)
  - Pass `onContextMenu` from `BranchNavigator` to `TreeGroupRow` when `item.remoteOwner` is set, opening `{ kind: MenuKind.Remote, state: { x, y, remote: item.remoteOwner } }`.

### 3. Shared Remote Menu Actions & Navigator Entry Points
- Extract a small reusable action builder (`src/components/chrome/overlays/menus/remoteMenuActions.tsx`) taking `{ remote, includeRemove, ... }` shared by:
  1. `RemoteContextMenu` (`MenuKind.Remote`, `includeRemove: true`, registered in `src/app-shell/AppOverlays.tsx`, copying `WorktreeContextMenu`), and
  2. `BranchContextMenu` (`includeRemove: false` — matching `refs/navigator/spec.md`, keeping destructive whole-remote deletion out of branch menus — rendered in a new `remote` group in `BranchContextMenu.tsx` when `policy.configuredRemote` is non-null; `BranchContextMenuPolicy` resolves `info?.remote` only when `isRemote && remotes.some(r => r.name === info.remote)`, preserving #784 fail-closed semantics).
- **Copy URL rule:** Inspect `remote.fetchUrl` and `remote.pushUrl` with `isRedactedRemoteUrl()`. Omit Copy for any empty or redacted URL; show a single "Copy remote URL" when fetch and push match, or separate "Copy fetch URL" / "Copy push URL" when they differ.
- **Navigator "Add remote…" entry points:**
  - `All` view: right-aligned `+` icon button passed via `SectionHeader`'s existing `action` prop on the `remotes` section when the `Remotes` section is shown (sibling of the collapse toggle button, matching `sweepAction` and `TagRemoteRefreshButton`).
  - Dedicated `Remotes` category tab (non-empty): standalone `NavItemKind.AddRemote` top action row (mirroring `NavItemKind.TagRefresh` / `NavItemKind.Sweep`, height `28px`).
  - Dedicated `Remotes` category tab (empty, no search query): primary button in `NavEmptyState` calling `openRepoSettings("remotes", { kind: "add" })`. In `BranchNavigator.tsx`, allow `category === NavCategory.Remotes` to reach `NavEmptyState` even when `isEmpty` is true (so freshly `git init`-ed repos still show the CTA instead of `"Nothing here yet"`).

### 4. Pure Protocol Conversion (`src/lib/remoteUrlProtocol.ts`) & Redacted / Query-Token Guard
- **Acyclic module split (`src/lib/remoteUrlRedaction.ts` + `src/lib/remoteUrlProtocol.ts`):**
  - `src/lib/remoteUrlRedaction.ts` (leaf with **zero** imports from `remotes.ts`, keeping `bun run cycles` empty):
    - `hasTokenQueryParam(raw: string): boolean` — matches case-insensitive `*access_token=<non-empty>` and `*private_token=<non-empty>` (mirroring `TOKEN_QUERY_KEYS` in `src-tauri/src/redact/patterns.rs`, catching both raw tokens and `***`).
    - `isRedactedRemoteUrl(raw: string): boolean` — returns `true` if authority userinfo (decoded) is `***` or contains `:***@`, or if a matched token query parameter (`*access_token=`, `*private_token=`, case-insensitive) has value `***`.
  - `src/lib/remoteUrlProtocol.ts` (imports downward from `remotes.ts` and `remoteUrlRedaction.ts`):
    - `RemoteProtocol = { Https: "https", Ssh: "ssh" } as const` (typed const object per `architecture-rules-react.md §1`).
    - `detectRemoteProtocol(raw: string, opts?: { forgeOverride?: string | null }): RemoteProtocol | null` — returns `"https"` or `"ssh"` only when `raw` is non-empty, not redacted, has no `?` query or `#` fragment, valid per `detectRemoteUrl`, uses HTTP(S) or SSH/scp (not `git://`), and is not Azure DevOps (`dev.azure.com` / `ssh.dev.azure.com` / `*.visualstudio.com` or `opts.forgeOverride === "azure-devops"`, whose HTTPS and SSH path schemas differ).
    - `convertRemoteUrlProtocol(raw: string, target: RemoteProtocol, opts?: { webRoot?: string | null; forgeOverride?: string | null }): { url: string; checkSshPort: boolean } | null`:
      - Extracts raw path directly from `raw` so trailing `.git` presence/absence is preserved verbatim (`detectRemoteUrl` strips `.git`), and formats IPv6 hosts with `[${host}]` in **both** directions (`ssh://git@[::1]/...` and `https://[::1]/...`).
      - **HTTP(S) → SSH:** drops `user@`; if `opts.webRoot` is an explicit valid HTTP(S) override whose hostname matches the URL's host and carries a non-empty subpath prefix (e.g. `/gitea`) and raw path begins with it, strips that subpath; if explicit port or IPv6 host, emits `ssh://git@<formattedHost>[:<port>]/<rawPath>` (setting `checkSshPort: true` when an explicit HTTP port was carried over); otherwise emits `git@<host>:<rawPath>`.
      - **SSH → HTTPS:** drops SSH port and `user@`; if `opts.webRoot` is an explicit valid HTTP(S) override (never a synthesized `defaultWebRoot` from the saved remote) whose hostname matches the URL's host (or matches the remote's original host when the user did not change hosts), prefixes `${webRoot}/${rawPath}` without double-prefixing if `rawPath` already starts with `webRoot`'s subpath; otherwise emits `https://<formattedHost>/<rawPath>`.
- **Redacted `***` & query-token rejection at both boundaries:**
  - Frontend: `httpUrlHasPassword` in `src/lib/remotes.ts` checks `isRedactedRemoteUrl(url) || hasTokenQueryParam(url)` **before** the `if (at < 0) return false;` early return so both `https://***@host/o/r.git` and `https://host/o/r.git?access_token=***` (or unredacted `?access_token=...`) fail `httpUrlHasPassword`, `detectRemoteUrl`, `validateRemoteUrl`, and onboarding clone validation — disabling Save and protocol switching automatically.
  - Rust: `ensure_url_has_no_credentials` in `src-tauri/src/git/write/operands.rs` rejects decoded `userinfo == "***"` and reuses `crate::redact`'s query-token matcher (`has_token_query_param` backed by `query_value_span_at`) so both redacted `***` placeholders (`ACCESS_TOKEN=***`, `oauth_access_token=***`) and raw query tokens are rejected before invoking git.
- **`SegmentedControl` extension (`src/components/ui/SegmentedControl.tsx`):**
  - Broaden `value` to `T | null` and add `disabled?: boolean` (adds `disabled` attribute on radio buttons, guards `onClick`/`onKeyDown`, dims track visually, keeps `dark:` and `focusRing`).

### 5. File-Size Ceiling & Module Split Plan
- `src/lib/remotes.ts` (399/400 lines): stays ≤ 400 by placing redaction/query-token helpers in `src/lib/remoteUrlRedaction.ts` and protocol conversion in `src/lib/remoteUrlProtocol.ts`, and folding the check into `httpUrlHasPassword` without increasing `remotes.ts` past 400 lines.
- `src/components/navigation/branch-navigator/navItems.ts` (354/400 lines): keep the `NavItemKind.AddRemote` and `remoteOwner` additions compact (<25 lines) so it stays comfortably under 400 lines; if it approaches 390, extract `refItems` into a sibling helper.
- `src/components/chrome/repo-settings/remotes-panel/`: keep protocol switcher UI in a dedicated leaf component `RemoteProtocolSwitch.tsx` so `RemoteEditor.tsx` (109 lines) and `AddRemoteForm.tsx` (111 lines) stay lean and consistent.

## Risks / Trade-offs

- **Explicit HTTP port carried into `ssh://` may differ from the server's actual SSH port** (e.g. Gitea HTTP `:3000` vs SSH `:2222`) → Display a non-blocking inline hint prompting the user to verify the SSH port; keep the URL field editable before Save.
- **Scroll race between `RepoSettingsModal` (`remotesRef.scrollIntoView`) and `RemotesPanel` (target card `scrollIntoView`)** → Consume `repoSettingsRemotesIntent` only after `!loading && !error` inside `RemotesPanel` so the target card scroll runs after rows mount and wins over the modal's initial section scroll.
- **Single-URL editing on a remote with a distinct `pushurl`** → Matches existing `RemoteEditor` + `set_remote_url` behavior (repoints single `pushurl`, errors on multi-`pushurl`); deferred to a follow-up if separate push URL editing is needed.
- **7 i18n locales (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`)** → Add all new `navigation` / `settings` / `common` keys across every locale file so locale-parity tests stay green.
