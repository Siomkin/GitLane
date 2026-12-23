# Proposal: Remote Context Menu & HTTPS ⇄ SSH Switching (#817)

## Why

GitLane already supports full remote management in Repository settings → Remotes (PR #45), but getting there requires navigating through the toolbar provider indicator → popover → Manage remotes. In the branch navigator, right-clicking a remote branch only opens branch-level actions (`BranchContextMenu`), Tree-mode remote folder rows (`origin`) have no context menu at all, and there is no "Add remote…" entry point in the navigator. Switching an existing remote between HTTPS and SSH also requires manually rewriting the URL.

This change surfaces remote management directly from the navigator and graph remote pills by deep-linking into the existing Remotes panel, and adds a one-click HTTPS ⇄ SSH protocol toggle to the existing `RemoteEditor` and `AddRemoteForm`.

## Scope & Process Boundary

- **GitHub Issue:** #817
- **Processes touched:** Frontend (`src/`) plus a small Rust operand-validation hardening in `src-tauri/src/git/write/operands.rs` so redacted `***` URLs cannot be written back to `.git/config`. This is the only departure from the issue's "no backend changes" first version.
- **IPC changes:** None. Reuses the existing `list_remotes`, `add_remote`, `set_remote_url`, `set_remote_forge_config`, and `remove_remote` commands verbatim.

## What Changes

1. **Remote context menu (`MenuKind.Remote` + `RemoteContextMenu`)**
   - Add `MenuKind.Remote` to the exclusive menu slot (`src/store/ui/menus.ts`) and register `RemoteContextMenu` in `src/app-shell/AppOverlays.tsx`, following the `WorktreeContextMenu` / `TagContextMenu` pattern.
   - Menu items (shown only for configured remotes):
     - **Edit remote URL…** — closes the menu and floating navigator overlay, and opens Repository settings → Remotes targeted at that remote's inline `RemoteEditor` (scrolled into view after expansion, URL focused).
     - **Add remote…** — closes the menu and floating navigator overlay, and opens Repository settings → Remotes with `AddRemoteForm` expanded (scrolled into view after expansion, name focused).
     - **Copy remote URL** (or **Copy remote fetch URL** + **Copy remote push URL** when distinct, omitted when empty or redacted).
     - **Manage remotes in settings…** — closes the menu and floating navigator overlay, and opens Repository settings → Remotes.
     - **Remove remote…** (danger group, `RemoteContextMenu` only) — reuses the existing confirm dialog and a single shared store-owned `removeRemote` + refresh/PR-reset flow.
   - Wire `RemoteContextMenu` onto Tree-mode remote root folder rows (`TreeGroupRow`), deriving the owning remote from leaf `BranchInfo.remote` values rather than splitting `path` on `/` (supporting remote names containing `/` and single-child collapsed chains).
   - Add a **Remote** action group to `BranchContextMenu` (Edit, Add, Copy, Manage — omitting `Remove remote…`) for remote-tracking branches (both navigator rows and graph pills) when `BranchInfo.remote` resolves to a configured remote (fail-closed when `BranchInfo.remote` is null or unresolved, per #784).
   - Add **"Add remote…"** entry points in the branch navigator: a `+` action button on the `Remotes` `SectionHeader` in `All` view (when the `Remotes` section is shown), a standalone action row in the dedicated `Remotes` tab when non-empty (mirroring `TagRefresh` / `Sweep`), and a CTA button in `NavEmptyState` for the empty `Remotes` tab (including in otherwise empty/unborn repositories).

2. **One-shot deep-link targeting for Repository settings → Remotes**
   - Extend `openRepoSettings("remotes", target)` in `src/store/ui/windows.ts` with a transient `repoSettingsRemotesIntent` (`{ kind: "edit"; remote: string } | { kind: "add" } | null`), copying the `identitiesIntent` / `accountsConnectIntent` pattern in `src/store/ui/settings.ts`, closing open menus (`menu: null`) and the floating navigator overlay (`navOpen: false`), and clearing the intent in `closeRepoSettings`, `resetRepoScopedWindows`, and `RepoSwitchReset` (`src/store/ui.ts`).
   - Update `RemotesPanel`, `RemoteRow`, and `AddRemoteForm` so the intent is consumed once `!loading && !error`, entering edit mode on the target remote (or expanding `AddRemoteForm`), focusing its input, and scrolling the expanded card/form into view in a post-expansion effect without racing `RepoSettingsModal`'s section scroll.

3. **HTTPS ⇄ SSH protocol toggle in `RemoteEditor` and `AddRemoteForm`**
   - Extend `src/components/ui/SegmentedControl.tsx` to support `value: T | null` (unselected state) and `disabled?: boolean` (blocking clicks and arrow-key changes).
   - Add a cycle-free leaf `src/lib/remoteUrlRedaction.ts` and a pure protocol-conversion module `src/lib/remoteUrlProtocol.ts` (keeping `src/lib/remotes.ts` within the 400-line ceiling and `bun run cycles` acyclic) that converts between HTTP(S) and SSH while preserving host, path, and `.git` suffix presence/absence, dropping HTTPS `user@` and default ports, formatting bracketed IPv6 hosts in both directions, using `ssh://git@host:port/path` for explicit non-default ports or IPv6 hosts, handling Gitea/Forgejo reverse-proxy subpaths, and returning `null` for empty/invalid/redacted/query-or-fragment/unsupported (`git://`, cloud or self-hosted Azure DevOps) URLs.
   - Render the HTTPS / SSH `SegmentedControl` beside the URL field in `RemoteEditor` and `AddRemoteForm`, rewriting the input immediately on toggle (user can still edit before saving), restoring the exact previous URL when toggled back unedited, and showing a non-default port check hint when an explicit HTTP port is carried into `ssh://`.

4. **Redacted `***` URL protection (frontend + Rust operand guard)**
   - Reject redacted credential markers (`https://***@host/...`, `https://user:***@host/...`, and `*access_token=***` / `*private_token=***`, case-insensitive) in the remote editors, the protocol converter, clone URL validation, and `ensure_url_has_no_credentials` in `src-tauri/src/git/write/operands.rs`. `detectRemoteUrl` is unchanged, so remotes that already work keep their provider, account, and transport auth.

5. **PR cache freshness on default remote host/path/forge change or removal**
   - Reset `usePulls` before awaiting the repo refresh whenever the default remote's effective host, path, or forge config changes (or the default remote is removed), and let the full refresh publish remotes and forge together, preventing stale PR lists, per-PR cached details, stack badges, or in-flight detail loads from a previous host/repo from leaking onto the new remote or surviving a failed fetch.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `refs/navigator`: Remote folder right-click context menu in Tree mode, remote-level actions on remote-tracking branch menus (navigator rows and graph pills), and "Add remote…" entry points in the Remotes section/tab/empty state.
- `chrome/settings-navigation`: Deep-linking into Repository settings → Remotes targeting a specific remote's inline editor or expanding the Add remote form, with one-shot consumption and clean reset on close/repo switch.
- `accounts/transport`: HTTPS ⇄ SSH protocol switching in remote editors, pure URL protocol conversion rules (ports, `.git` suffix, Gitea/Forgejo subpath, IPv6, lossless toggle-back, unsupported schemes), and rejecting redacted `***` URLs from conversion and persistence.

## Non-goals

- Creating a separate remote-edit modal or popover duplicating `RemoteEditor` / `AddRemoteForm`.
- Editing separate `pushurl` values or multi-value remote URLs in v1 (`set_remote_url` continues to repoint single-pushurl remotes and reject multi-pushurl remotes).
- Adding new Tauri commands, new IPC payloads, or new JS/Rust dependencies.
- Listing configured remotes that have zero remote-tracking branches as synthetic rows in the branch navigator.
- Auto-probing remote SSH port numbers over the network.
- Rejecting raw (unredacted) query tokens. `ensure_url_has_no_credentials` also guards clone and leased force-push, so that would break remotes that work today; it needs its own change.

## Secrets, Auth & IPC Risk

- **No provider tokens in JS/Zustand:** Protocol switching only rewrites the non-secret remote URL string in local component draft state; no secrets cross IPC or enter stores. Only `approve_https_credential`, `save_provider_token`, and `answer_ssh_prompt` remain allowed to receive user-entered secrets.
- **Redacted URL write-back prevention:** `list_remotes` already runs `redact_url_credentials`, which emits `***` for passwords, secret-like usernames (`https://***@host/o/r.git`), and token query parameters. Previously `https://***@host/o/r.git` and `?access_token=***` bypassed both frontend validation and Rust `ensure_url_has_no_credentials`. Closing both gaps guarantees redacted URLs stay un-savable and un-convertible until replaced with a clean URL.
- **Per-remote account unbinding:** Switching an HTTPS remote to SSH drops `user@` from the URL; after `set_remote_url` succeeds, `listRemotes()` → `syncRepoAccount(path)` automatically re-derives per-remote auth from git config so the SSH remote no longer carries an HTTPS username binding.

## Impact

- **Frontend UI & state:** `src/store/ui/{menus,windows,exports}.ts`, `src/store/ui.ts`, `src/app-shell/AppOverlays.tsx`, `src/components/ui/SegmentedControl.tsx`, `src/components/chrome/overlays/menus/{RemoteContextMenu,remoteMenuActions,BranchContextMenu,branchContextMenuPolicy}.*`, `src/components/navigation/branch-navigator/`, `src/components/chrome/repo-settings/remotes-panel/`, `src/lib/{remoteUrlRedaction,remoteUrlProtocol,remotes}.ts`, `src/store/repoRemoteActions.ts`, and i18n locales (`src/lib/i18n/locales/*/{navigation,settings,common}.json`).
- **Rust backend (hardening only):** `src-tauri/src/git/write/operands.rs` (reject redacted `***` credential placeholders in `ensure_url_has_no_credentials`).
- **Tests:** Co-located Vitest unit & component tests for protocol conversion, menus, navigator rows, `SegmentedControl`, `RemotesPanel` deep-linking, and Rust unit tests in `operands.rs`.
