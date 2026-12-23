# Tasks: Remote Context Menu & HTTPS ⇄ SSH Switching (#817)

## 1. Rust Write-Operand Validation Hardening

- [ ] 1.1 Update `ensure_url_has_no_credentials` in `src-tauri/src/git/write/operands.rs` to reject decoded `userinfo == "***"` and reuse `crate::redact`'s query-token matcher (case-insensitive `*access_token=` / `*private_token=`) so both redacted `***` placeholders and raw token query values are rejected without echoing secrets
- [ ] 1.2 Add unit tests in `src-tauri/src/git/write/operands.rs` covering `https://***@example.com/team/repo.git`, `https://alice:***@example.com/team/repo.git`, `?access_token=***`, `?ACCESS_TOKEN=***`, `?oauth_access_token=***`, and raw `?private_token=secret`

## 2. Pure Protocol Conversion & Redaction Helpers (`src/lib/`)

- [ ] 2.1 Create cycle-free leaf `src/lib/remoteUrlRedaction.ts` exporting `isRedactedRemoteUrl` and `hasTokenQueryParam` (zero `remotes.ts` imports; matching decoded `userinfo === "***"`, `:***@`, and case-insensitive `*access_token=` / `*private_token=` query params)
- [ ] 2.2 Hook `isRedactedRemoteUrl` and `hasTokenQueryParam` into `httpUrlHasPassword` in `src/lib/remotes.ts` **before** the `at < 0` early return while keeping `remotes.ts` at or under 400 lines so redacted `***` and query-token URLs fail validation (including onboarding clone URL validation)
- [ ] 2.3 Create `src/lib/remoteUrlProtocol.ts` (importing downward from `remotes.ts` and `remoteUrlRedaction.ts`) exporting `RemoteProtocol` (`as const`), `detectRemoteProtocol`, and `convertRemoteUrlProtocol` (preserving host/path/`.git` suffix, dropping HTTPS `user@`, bracketed IPv6 in both directions, `ssh://` for explicit ports or IPv6 with `checkSshPort` hint, explicit matching Gitea/Forgejo `webRoot` subpath add/strip without double-prefixing or host hijacking, and returning `null` for empty/invalid/redacted/query-or-fragment/`git://`/Azure DevOps cloud or `azure-devops` override URLs)

## 3. Shared UI Primitive & Store Plumbing (`src/components/ui/`, `src/store/`)

- [ ] 3.1 Extend `src/components/ui/SegmentedControl.tsx` to support `value: T | null` (unselected state) and `disabled?: boolean` (disabling buttons, click handlers, and arrow-key navigation with dark-mode styling)
- [ ] 3.2 Add `MenuKind.Remote`, `RemoteMenu`, `OpenMenu` variant, and `remoteMenuOf` selector in `src/store/ui/menus.ts`, and re-export them from `src/store/ui/exports.ts` (surfaced through `src/store/ui.ts`)
- [ ] 3.3 Add `RepoSettingsRemotesIntent` (`{ kind: "edit"; remote: string } | { kind: "add" } | null`), `repoSettingsRemotesIntent`, `clearRepoSettingsRemotesIntent`, and optional `target` argument on `openRepoSettings` in `src/store/ui/windows.ts`, clearing the intent in `closeRepoSettings` and `resetRepoScopedWindows`, adding `"repoSettingsRemotesIntent"` to `RepoSwitchReset` in `src/store/ui.ts`, re-exporting the type in `src/store/ui/exports.ts`, closing both `menu: null` and `navOpen: false` on `openRepoSettings`, and adding `overlayOpenWindows(s)` to `navOverlayBlocking` in `BranchNavigatorOverlay.tsx`
- [ ] 3.4 Update `src/store/repoRemoteActions.ts`: (a) in `saveRemoteConfig`, when the default remote's effective host, path, or forge config changes, call `usePulls.getState().reset()` and await `listRemotes()` + `refresh()` so stale PR lists/details never survive; (b) move the `removeRemote` post-write sequence (repo-session guard, `usePulls.getState().reset()` when removing the default remote, `listRemotes()`, `refresh()`) into one shared store action used by both `RemotesPanel` and `RemoteContextMenu`

## 4. Context Menus (`src/components/chrome/overlays/menus/`, `src/app-shell/`)

- [ ] 4.1 Create shared remote menu action builder (`src/components/chrome/overlays/menus/remoteMenuActions.tsx`) taking `includeRemove: boolean` and providing Edit remote URL…, Add remote…, Copy URL / Copy fetch+push URL (omitting empty or redacted URLs), Manage remotes in settings…, and (only when `includeRemove` is true) Remove remote… (reusing the confirm dialog + shared store `removeRemote` action)
- [ ] 4.2 Create `src/components/chrome/overlays/menus/RemoteContextMenu.tsx` (rendering only for configured remotes in `useRepo.remotes`, passing `includeRemove: true`), export it from `menus/index.ts` and `overlays/index.ts`, and register it in `OVERLAYS` in `src/app-shell/AppOverlays.tsx`
- [ ] 4.3 Extend `src/components/chrome/overlays/menus/branchContextMenuPolicy.ts` with `configuredRemote: string | null` (non-null only when `isRemote` and `info?.remote` matches a configured remote in `remotes`, fail-closed otherwise) and add the shared remote group (`includeRemove: false`) to `src/components/chrome/overlays/menus/BranchContextMenu.tsx`

## 5. Branch Navigator Integration (`src/components/navigation/branch-navigator/`)

- [ ] 5.1 Thread `remote: b.remote` onto `NavRefItem` in `src/components/navigation/branch-navigator/useNavigatorSections.ts`
- [ ] 5.2 Compute `commonRemote` per node in `src/components/navigation/branch-navigator/refTree.ts` (initializing the walker with `parentGroupRemote = null` at root, never `tree.commonRemote`) and emit `remoteOwner` on `NavItemKind.Group` in `navItems.ts` only for the first remote-owning group (supporting slashed remote names and single-child collapsed chains, excluding nested branch-prefix subfolders and multi-remote groups)
- [ ] 5.3 Add optional `onContextMenu` prop to `src/components/navigation/branch-navigator/rows/TreeGroupRow.tsx` and wire it in `BranchNavigator.tsx` when `item.remoteOwner` matches a configured remote
- [ ] 5.4 Add "Add remote…" entry points: `+` action button on the `Remotes` `SectionHeader` in `All` view (when the `Remotes` section is shown), standalone `NavItemKind.AddRemote` top action row in the dedicated `Remotes` tab when non-empty (`navItems.ts` + `BranchNavigator.tsx`), and empty-state button in `NavEmptyState.tsx` when `category === NavCategory.Remotes && query === ""` (routing `category === NavCategory.Remotes` to `NavEmptyState` even when `isEmpty` is true)

## 6. Repository Settings → Remotes Panel & Protocol Switcher

- [ ] 6.1 Create `src/components/chrome/repo-settings/remotes-panel/RemoteProtocolSwitch.tsx` wrapping `SegmentedControl` for HTTPS / SSH selection and rendering the optional non-default SSH port check hint
- [ ] 6.2 Integrate `RemoteProtocolSwitch` into `RemoteEditor.tsx` (passing only an explicit validated draft `webUrl` override — never a synthesized `defaultWebRoot` — plus draft `forge` override) and `AddRemoteForm.tsx`, immediately rewriting the URL input on toggle while keeping it editable and disabled on empty/invalid/redacted/query-or-fragment/unsupported URLs
- [ ] 6.3 Lift/connect edit and add-form open state in `RemotesPanel.tsx`, `RemoteRow.tsx`, and `AddRemoteForm.tsx` to consume `repoSettingsRemotesIntent` once `!loading && !error`, focus its input, scroll the expanded row or add form into view in a post-expansion effect, and clear the intent (silently clearing if the remote no longer exists)

## 7. Localization (`src/lib/i18n/locales/`)

- [ ] 7.1 Add all new UI strings (remote context menu items, navigator Add remote labels/aria, protocol toggle labels and SSH port hint) across all 7 locales (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`) in `navigation.json`, `settings.json`, and `common.json`

## 8. Tests

- [ ] 8.1 Add unit tests in `src/lib/remoteUrlProtocol.test.ts` (and `remoteUrlRedaction.test.ts` / `remotes.test.ts`) covering HTTPS ⇄ SCP SSH, explicit ports + `checkSshPort`, SSH port stripping, HTTPS `user@` stripping, `.git` suffix preservation, IPv6 round-trip (brackets in both directions), Gitea/Forgejo explicit `webRoot` subpath round-trip, editing to another host without `webRoot` hijack, query/fragment URLs, cloud + self-hosted Azure DevOps, `git://`, and redacted `***` + token query URLs → `null` / invalid
- [ ] 8.2 Extend `src/components/ui/SegmentedControl.test.tsx` for `value={null}` and `disabled` (click and keyboard arrows blocked)
- [ ] 8.3 Add tests for `RemoteContextMenu` (Edit/Add intent + close + nav dismiss, Copy single vs distinct URLs, empty/redacted URL omitted, Remove confirm + shared store refresh, unconfigured remote not rendered) and extend `BranchContextMenu` / `branchContextMenuPolicy` tests for remote group (configured remote, slashed remote name, `Remove remote…` excluded, local/unconfigured fail-closed)
- [ ] 8.4 Extend `refTree.test.ts` / `navItems.test.ts` / `BranchNavigator.test.tsx` for `remoteOwner` resolution (single-remote repo root, slashed remote, single-child collapsed root, nested subfolder excluded, multi-remote parent excluded), Add remote entry points (All header `+`, Remotes tab action row, empty state including empty/unborn repo), and unpinned `BranchNavigatorOverlay` dismissal when opening Repository settings
- [ ] 8.5 Extend `src/components/chrome/repo-settings/remotes-panel/RemotesPanel.test.tsx` and `src/store/repoRemoteActions.test.ts` / `src/store/ui.test.ts` for deep-link `{ kind: "edit", remote }` and `{ kind: "add" }`, missing-remote intent graceful clear, repo-switch reset of `repoSettingsRemotesIntent`, protocol switching + save, failed save input retention, redacted `***` disabled save/toggle, and PR cache reset on default remote host/path/forge change (including fetch failure / unsupported forge) and default remote removal

## 9. Verification (Definition of Done)

- [ ] 9.1 Run frontend verification inside the worktree: `bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run build`, `bun run sizes`, and `bun run cycles`
- [ ] 9.2 Run Rust verification inside `src-tauri/`: `cargo check`, `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, and `cargo test`
