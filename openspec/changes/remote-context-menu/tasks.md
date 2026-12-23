# Tasks: Remote Context Menu & HTTPS ⇄ SSH Switching (#817)

## 1. Rust Write-Operand Validation Hardening

- [ ] 1.1 Update `ensure_url_has_no_credentials` in `src-tauri/src/git/write/operands.rs` to reject redacted credential placeholders (`userinfo == "***"` and redacted token query values `access_token=***` / `private_token=***`) without echoing secrets
- [ ] 1.2 Add unit tests in `src-tauri/src/git/write/operands.rs` covering `https://***@example.com/team/repo.git`, `https://alice:***@example.com/team/repo.git`, and `?access_token=***` / `?private_token=***`

## 2. Pure Protocol Conversion & Redaction Helpers (`src/lib/`)

- [ ] 2.1 Create `src/lib/remoteUrlProtocol.ts` exporting `RemoteProtocol` (`as const`), `isRedactedRemoteUrl`, `detectRemoteProtocol`, and `convertRemoteUrlProtocol` (preserving host/path/`.git` suffix, dropping HTTPS `user@`, `ssh://` for explicit ports or IPv6 with `checkSshPort` hint, Gitea/Forgejo `webRoot` subpath add/strip without double-prefixing, and returning `null` for empty/invalid/redacted/`git://`/Azure DevOps URLs)
- [ ] 2.2 Hook `isRedactedRemoteUrl` into `src/lib/remotes.ts` (`httpUrlHasPassword` / `detectRemoteUrl`) while keeping `remotes.ts` at or under 400 lines so redacted `***` URLs fail validation

## 3. Shared UI Primitive & Store Plumbing (`src/components/ui/`, `src/store/`)

- [ ] 3.1 Extend `src/components/ui/SegmentedControl.tsx` to support `value: T | null` (unselected state) and `disabled?: boolean` (disabling buttons, click handlers, and arrow-key navigation with dark-mode styling)
- [ ] 3.2 Add `MenuKind.Remote`, `RemoteMenu`, `OpenMenu` variant, and `remoteMenuOf` selector in `src/store/ui/menus.ts` (and re-export from `src/store/ui/index.ts` / `src/store/ui.ts`)
- [ ] 3.3 Add `RepoSettingsRemotesIntent` (`{ kind: "edit"; remote: string } | { kind: "add" } | null`), `repoSettingsRemotesIntent`, `clearRepoSettingsRemotesIntent`, and optional `target` argument on `openRepoSettings` in `src/store/ui/windows.ts`, clearing the intent in `closeRepoSettings` and `resetRepoScopedWindows` and closing open menus on open
- [ ] 3.4 Update `saveRemoteConfig` in `src/store/repoRemoteActions.ts` to force-reload pull requests when the default remote's effective host or path changes so cached per-PR details from a previous remote are never retained

## 4. Context Menus (`src/components/chrome/overlays/menus/`, `src/app-shell/`)

- [ ] 4.1 Create shared remote menu action builder (`src/components/chrome/overlays/menus/remoteMenuActions.tsx`) providing Edit remote URL…, Add remote…, Copy URL / Copy fetch+push URL (omitting redacted URLs), Manage remotes in settings…, and Remove remote… (reusing the existing confirm dialog + `removeRemote` + refresh flow)
- [ ] 4.2 Create `src/components/chrome/overlays/menus/RemoteContextMenu.tsx` (rendering only for configured remotes in `useRepo.remotes`), export it from `menus/index.ts` and `overlays/index.ts`, and register it in `OVERLAYS` in `src/app-shell/AppOverlays.tsx`
- [ ] 4.3 Extend `src/components/chrome/overlays/menus/branchContextMenuPolicy.ts` with `configuredRemote: string | null` (non-null only when `isRemote` and `info?.remote` matches a configured remote in `remotes`, fail-closed otherwise) and add the shared remote group to `src/components/chrome/overlays/menus/BranchContextMenu.tsx`

## 5. Branch Navigator Integration (`src/components/navigation/branch-navigator/`)

- [ ] 5.1 Thread `remote: b.remote` onto `NavRefItem` in `src/components/navigation/branch-navigator/useNavigatorSections.ts`
- [ ] 5.2 Compute `commonRemote` per node in `src/components/navigation/branch-navigator/refTree.ts` and emit `remoteOwner` on `NavItemKind.Group` in `navItems.ts` only for the first remote-owning group (supporting slashed remote names and single-child collapsed chains, excluding nested branch-prefix subfolders and multi-remote groups)
- [ ] 5.3 Add optional `onContextMenu` prop to `src/components/navigation/branch-navigator/rows/TreeGroupRow.tsx` and wire it in `BranchNavigator.tsx` when `item.remoteOwner` matches a configured remote
- [ ] 5.4 Add "Add remote…" entry points: `+` action button on the `Remotes` `SectionHeader` in `All` view, standalone `NavItemKind.AddRemote` top action row in the dedicated `Remotes` tab when non-empty (`navItems.ts` + `BranchNavigator.tsx`), and empty-state button in `NavEmptyState.tsx` when `category === NavCategory.Remotes && query === ""`

## 6. Repository Settings → Remotes Panel & Protocol Switcher

- [ ] 6.1 Create `src/components/chrome/repo-settings/remotes-panel/RemoteProtocolSwitch.tsx` wrapping `SegmentedControl` for HTTPS / SSH selection and rendering the optional non-default SSH port check hint
- [ ] 6.2 Integrate `RemoteProtocolSwitch` into `RemoteEditor.tsx` (passing `effectiveRemoteInfo` / draft `webUrl` override `webRoot`) and `AddRemoteForm.tsx`, immediately rewriting the URL input on toggle while keeping it editable and disabled on empty/invalid/redacted/unsupported URLs
- [ ] 6.3 Lift/connect edit and add-form open state in `RemotesPanel.tsx`, `RemoteRow.tsx`, and `AddRemoteForm.tsx` to consume `repoSettingsRemotesIntent` once `!loading && !error`, scroll the targeted row or add form into view, focus its input, and clear the intent (silently clearing if the remote no longer exists)

## 7. Localization (`src/lib/i18n/locales/`)

- [ ] 7.1 Add all new UI strings (remote context menu items, navigator Add remote labels/aria, protocol toggle labels and SSH port hint) across all 7 locales (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`) in `navigation.json`, `settings.json`, and `common.json`

## 8. Tests

- [ ] 8.1 Add unit tests in `src/lib/remoteUrlProtocol.test.ts` covering HTTPS ⇄ SCP SSH, explicit ports + `checkSshPort`, SSH port stripping, HTTPS `user@` stripping, `.git` suffix preservation, IPv6, Gitea/Forgejo `webRoot` subpath round-trip, Azure DevOps, `git://`, and redacted `***` URLs → `null`
- [ ] 8.2 Extend `src/components/ui/SegmentedControl.test.tsx` for `value={null}` and `disabled` (click and keyboard arrows blocked)
- [ ] 8.3 Add tests for `RemoteContextMenu` (Edit/Add intent + close, Copy single vs distinct URLs, redacted URL omitted, Remove confirm, unconfigured remote not rendered) and extend `BranchContextMenu` / `branchContextMenuPolicy` tests for remote group (configured remote, slashed remote name, local/unconfigured fail-closed)
- [ ] 8.4 Extend `refTree.test.ts` / `navItems.test.ts` / `BranchNavigator.test.tsx` for `remoteOwner` resolution (root remote, slashed remote, single-child collapsed root, nested subfolder excluded, multi-remote parent excluded) and Add remote entry points (All header `+`, Remotes tab action row, empty state)
- [ ] 8.5 Extend `src/components/chrome/repo-settings/remotes-panel/RemotesPanel.test.tsx` for deep-link `{ kind: "edit", remote }` and `{ kind: "add" }`, missing-remote intent graceful clear, protocol switching + save, failed save input retention, redacted `***` disabled save/toggle, and PR reload on default remote host/path change

## 9. Verification (Definition of Done)

- [ ] 9.1 Run frontend verification inside the worktree: `bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run build`, `bun run sizes`, and `bun run cycles`
- [ ] 9.2 Run Rust verification inside `src-tauri/`: `cargo check`, `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, and `cargo test`
