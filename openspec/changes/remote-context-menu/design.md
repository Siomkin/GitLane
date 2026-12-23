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
  - `src/store/ui/menus.ts`: Add `MenuKind.Remote = "remote"`, `RemoteMenu` (`{ x, y, remote: string }`), `OpenMenu` union member, and `remoteMenuOf` selector.
  - `src/store/ui/windows.ts`: Add transient `RepoSettingsRemotesIntent = { kind: "edit"; remote: string } | { kind: "add" } | null`, `repoSettingsRemotesIntent` state, `clearRepoSettingsRemotesIntent`, and optional second parameter `target?: RepoSettingsRemotesIntent` on `openRepoSettings(section?, target?)`. Clear `repoSettingsRemotesIntent` in `closeRepoSettings` and `resetRepoScopedWindows` (and close open menus via `menu: null` when `openRepoSettings` is invoked, matching `openRecovery` / `openCreateBranchFrom`).
  - `src/store/repoRemoteActions.ts`: On `saveRemoteConfig` when the default remote's URL changed its effective host or path, force-reload PRs (`usePulls.getState().loadPullRequests(true, true)`) after `listRemotes()` + `refresh()` so cached `prResources` from the previous repo/host cannot bleed into the new remote.
- **Why this over local callback / URL hash / new store:** Matches the existing `identitiesIntent`, `accountsConnectIntent`, and `cliLauncherIntent` pattern in `src/store/ui/settings.ts` without widening `useRepo` or inventing a service layer.
- **Mount & scroll coordination:** `RemotesPanel` starts with `loading = true` and renders rows only after `listRemotes()` settles, while `RepoSettingsModal` runs `remotesRef.current?.scrollIntoView` on `[open, section]`. `RemotesPanel` consumes `repoSettingsRemotesIntent` in an effect gated on `!loading && !error`, lifting `editingRemote: string | null` and `addFormOpen: boolean` into `RemotesPanel` (or controlled props on `RemoteRow` and `AddRemoteForm`), calling `clearRepoSettingsRemotesIntent()` once consumed, and scrolling the targeted card/form ref into view after render. If the targeted remote is absent after load, clear the intent quietly.

### 2. Tree-Mode Remote Folder Ownership (`TreeGroupRow` + `refTree.ts`)
- **Problem:** Remote names may contain `/` (e.g. `team/upstream`), and `flattenRefTree` collapses single-child folder chains (so a remote `origin` whose only branches are `origin/feature/a` and `origin/feature/b` renders as a single top-level group `origin/feature`). Meanwhile, a nested subfolder `feature` inside `origin` (when `origin/main` also exists) should not impersonate the remote root.
- **Design:**
  - Thread `remote?: string | null` from `BranchInfo.remote` onto `NavRefItem` (`useNavigatorSections.ts`).
  - During `buildRefTree` / `flattenRefTree` (`refTree.ts`), compute `commonRemote: string | null` for each `RefTreeNode` (the single non-null `remote` shared by all descendant leaves, or `null` if leaves disagree or any leaf has `remote == null`).
  - Attach `remoteOwner: string | null` onto `NavItemKind.Group` only when `rowKind === RowKind.Remote`, `commonRemote !== null`, the parent group did **not** already have `commonRemote === child.commonRemote` (so nested subfolders like `origin/feature` beneath `origin` get `remoteOwner: null`), and the remote exists in `useRepo.remotes`.
  - Pass `onContextMenu` from `BranchNavigator` to `TreeGroupRow` when `item.remoteOwner` is set, opening `{ kind: MenuKind.Remote, state: { x, y, remote: item.remoteOwner } }`.

### 3. Shared Remote Menu Actions & Navigator Entry Points
- Extract a small pure/reusable action builder (`src/components/chrome/overlays/menus/remoteMenuActions.tsx` or `buildRemoteMenuItems`) shared by:
  1. `RemoteContextMenu` (`MenuKind.Remote`, registered in `src/app-shell/AppOverlays.tsx`, copying `WorktreeContextMenu`), and
  2. `BranchContextMenu` (a new `remote` group in `BranchContextMenu.tsx` when `policy.configuredRemote` is non-null — `BranchContextMenuPolicy` resolves `info?.remote` only when `isRemote && remotes.some(r => r.name === info.remote)`, preserving #784 fail-closed semantics).
- **Copy URL rule:** Inspect `remote.fetchUrl` and `remote.pushUrl` with `isRedactedRemoteUrl()`. Omit Copy for any redacted URL; show a single "Copy remote URL" when fetch and push match, or separate "Copy fetch URL" / "Copy push URL" when they differ.
- **Navigator "Add remote…" entry points:**
  - `All` view: right-aligned `+` icon button passed via `SectionHeader`'s existing `action` prop on the `remotes` section (sibling of the collapse toggle button, matching `sweepAction` and `TagRemoteRefreshButton`).
  - Dedicated `Remotes` category tab (non-empty): standalone `NavItemKind.AddRemote` top action row (mirroring `NavItemKind.TagRefresh` / `NavItemKind.Sweep`, height `28px`).
  - Dedicated `Remotes` category tab (empty, no search query): primary button in `NavEmptyState` calling `openRepoSettings("remotes", { kind: "add" })`.

### 4. Pure Protocol Conversion (`src/lib/remoteUrlProtocol.ts`) & Redacted `***` Guard
- **New module:** `src/lib/remoteUrlProtocol.ts` (keeps `src/lib/remotes.ts` at ≤ 400 lines; `remotes.ts` is currently 399/400).
- **Exports:**
  - `RemoteProtocol = { Https: "https", Ssh: "ssh" } as const` (typed const object per `architecture-rules-react.md §1`).
  - `isRedactedRemoteUrl(raw: string): boolean` — returns `true` if userinfo is `***` or contains `:***@`, or if a token query parameter (`access_token=`, `private_token=`) carries `***`.
  - `detectRemoteProtocol(raw: string): RemoteProtocol | null` — returns `"https"` or `"ssh"` only when `raw` is non-empty, not redacted, valid per `detectRemoteUrl`, uses HTTP(S) or SSH/scp (not `git://`), and is not Azure DevOps (`dev.azure.com` / `ssh.dev.azure.com` / `*.visualstudio.com`, whose HTTPS and SSH path schemas differ).
  - `convertRemoteUrlProtocol(raw: string, target: RemoteProtocol, opts?: { webRoot?: string | null }): { url: string; checkSshPort: boolean } | null`:
    - Extracts raw path directly from `raw` so trailing `.git` presence/absence is preserved verbatim (`detectRemoteUrl` strips `.git`).
    - **HTTP(S) → SSH:** drops `user@`; if `opts.webRoot` has a non-empty subpath prefix (e.g. `/gitea`) and raw path begins with it, strips that subpath; if explicit port or IPv6 host, emits `ssh://git@<host>[:<port>]/<rawPath>` (setting `checkSshPort: true` when explicit HTTP port was carried over); otherwise emits `git@<host>:<rawPath>`.
    - **SSH → HTTPS:** drops SSH port and `user@`; if `opts.webRoot` is valid HTTP(S), prefixes `${webRoot}/${rawPath}` without double-prefixing if `rawPath` already starts with `webRoot`'s subpath; otherwise emits `https://<host>/<rawPath>`.
- **Redacted `***` rejection at both boundaries:**
  - Frontend: `httpUrlHasPassword` / `detectRemoteUrl` in `src/lib/remotes.ts` delegates a 1-line check to `isRedactedRemoteUrl(url)` so `validateRemoteUrl` marks `https://***@host/o/r.git` and `?access_token=***` as invalid (`ok: false`), disabling Save and protocol switching automatically.
  - Rust: `ensure_url_has_no_credentials` in `src-tauri/src/git/write/operands.rs` also rejects `userinfo == "***"` and redacted token query values (`access_token=***`, `private_token=***`), closing the pre-existing write-back hole with unit tests.
- **`SegmentedControl` extension (`src/components/ui/SegmentedControl.tsx`):**
  - Broaden `value` to `T | null` and add `disabled?: boolean` (adds `disabled` attribute on radio buttons, guards `onClick`/`onKeyDown`, dims track visually, keeps `dark:` and `focusRing`).

### 5. File-Size Ceiling & Module Split Plan
- `src/lib/remotes.ts` (399/400 lines): stays ≤ 400 by placing all protocol conversion and `isRedactedRemoteUrl` logic in `src/lib/remoteUrlProtocol.ts` (single import + check in `remotes.ts`).
- `src/components/navigation/branch-navigator/navItems.ts` (354/400 lines): keep the `NavItemKind.AddRemote` and `remoteOwner` additions compact (<25 lines) so it stays comfortably under 400 lines; if it approaches 390, extract `refItems` into a sibling helper.
- `src/components/chrome/repo-settings/remotes-panel/`: keep protocol switcher UI in a dedicated leaf component `RemoteProtocolSwitch.tsx` so `RemoteEditor.tsx` (109 lines) and `AddRemoteForm.tsx` (111 lines) stay lean and consistent.

## Risks / Trade-offs

- **Explicit HTTP port carried into `ssh://` may differ from the server's actual SSH port** (e.g. Gitea HTTP `:3000` vs SSH `:2222`) → Display a non-blocking inline hint prompting the user to verify the SSH port; keep the URL field editable before Save.
- **Scroll race between `RepoSettingsModal` (`remotesRef.scrollIntoView`) and `RemotesPanel` (target card `scrollIntoView`)** → Consume `repoSettingsRemotesIntent` only after `!loading && !error` inside `RemotesPanel` so the target card scroll runs after rows mount and wins over the modal's initial section scroll.
- **Single-URL editing on a remote with a distinct `pushurl`** → Matches existing `RemoteEditor` + `set_remote_url` behavior (repoints single `pushurl`, errors on multi-`pushurl`); deferred to a follow-up if separate push URL editing is needed.
- **7 i18n locales (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`)** → Add all new `navigation` / `settings` / `common` keys across every locale file so locale-parity tests stay green.
