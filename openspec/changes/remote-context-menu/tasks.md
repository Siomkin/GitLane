# Tasks: Remote Context Menu & HTTPS ⇄ SSH Switching (#817)

## 1. Rust Write-Operand Validation Hardening

- [ ] 1.1 Update `ensure_url_has_no_credentials` in `src-tauri/src/git/write/operands.rs` to reject decoded `userinfo == "***"` and token query parameters (case-insensitive `*access_token=` / `*private_token=`, via `crate::redact`'s matcher) whose value is exactly `***`; leave raw query tokens accepted because clone and `push_endpoint` share this guard
- [ ] 1.2 Add unit tests in `src-tauri/src/git/write/operands.rs` rejecting `https://***@example.com/team/repo.git`, `https://alice:***@example.com/team/repo.git`, `?access_token=***`, `?ACCESS_TOKEN=***`, and `?oauth_access_token=***`, and still allowing a raw `?private_token=secret`

## 2. Pure Protocol Conversion & Redaction Helpers (`src/lib/`)

- [ ] 2.1 Create cycle-free leaf `src/lib/remoteUrlRedaction.ts` exporting `isRedactedRemoteUrl` (zero `remotes.ts` imports; matching a decoded `***` username or password and case-insensitive `*access_token=***` / `*private_token=***` query params)
- [ ] 2.2 Call `isRedactedRemoteUrl` from `validateRemoteUrl` in `src/lib/remotes.ts` (dedicated error message, file at or under 400 lines) and `validateCloneUrl` in `src/features/onboarding/onboarding.ts`; leave `httpUrlHasPassword` and `detectRemoteUrl` unchanged so configured remotes keep their provider and auth
- [ ] 2.3 Create `src/lib/remoteUrlProtocol.ts` (importing downward from `remotes.ts` and `remoteUrlRedaction.ts`) exporting `RemoteProtocol` (`as const`), `detectRemoteProtocol`, and `convertRemoteUrlProtocol` (preserving host/path/`.git` suffix, dropping HTTPS `user@` and default ports, bracketed IPv6 in both directions, `ssh://` for non-default ports or IPv6 with `checkSshPort` hint, host-matching `webRoot` subpath add/strip without double-prefixing, and returning `null` for empty/invalid/redacted/query-or-fragment/`git://`/Azure DevOps cloud or `azure-devops` override URLs)

## 3. Shared UI Primitive & Store Plumbing (`src/components/ui/`, `src/store/`)

- [ ] 3.1 Extend `src/components/ui/SegmentedControl.tsx` to support `value: T | null` (unselected state) and `disabled?: boolean` (disabling buttons, click handlers, and arrow-key navigation with dark-mode styling)
- [ ] 3.2 Add `MenuKind.Remote`, `RemoteMenu`, `OpenMenu` variant, and `remoteMenuOf` selector in `src/store/ui/menus.ts`, and re-export them from `src/store/ui/exports.ts` (surfaced through `src/store/ui.ts`)
- [ ] 3.3 Add `RepoSettingsRemotesIntent` (`{ kind: "edit"; remote: string } | { kind: "add" } | null`), `repoSettingsRemotesIntent`, `clearRepoSettingsRemotesIntent`, and optional `target` argument on `openRepoSettings` in `src/store/ui/windows.ts`, clearing the intent in `closeRepoSettings` and `resetRepoScopedWindows`, adding `"repoSettingsRemotesIntent"` to `RepoSwitchReset` in `src/store/ui.ts`, re-exporting the type in `src/store/ui/exports.ts`, closing both `menu: null` and `navOpen: false` on `openRepoSettings`, and adding `overlayOpenWindows(s)` to `navOverlayBlocking` in `BranchNavigatorOverlay.tsx`
- [ ] 3.4 Update `src/store/repoRemoteActions.ts`: (a) in `saveRemoteConfig`, when the default remote's effective host, path, or forge config changes, call `usePulls.getState().reset()` then `await refresh()` with no preceding `listRemotes()`, falling back to `await listRemotes()` only when `refresh()` returns `false`; (b) move the `removeRemote` post-write sequence (repo-session guard, `usePulls.getState().reset()` when removing the default remote, the same `refresh()`-first reload) into one shared store action used by both `RemotesPanel` and `RemoteContextMenu`

## 4. Context Menus (`src/components/chrome/overlays/menus/`, `src/app-shell/`)

- [ ] 4.1 Create shared remote menu action builder (`src/components/chrome/overlays/menus/remoteMenuActions.tsx`) taking `includeRemove: boolean` and providing Edit remote URL…, Add remote…, Copy remote URL / Copy remote fetch+push URL (omitting empty or redacted URLs), Manage remotes in settings…, and (only when `includeRemove` is true) Remove remote… (reusing the confirm dialog + shared store `removeRemote` action)
- [ ] 4.2 Create `src/components/chrome/overlays/menus/RemoteContextMenu.tsx` (header with remote name, Default badge, and host; rendering only for configured remotes in `useRepo.remotes`, passing `includeRemove: true`), export it from `menus/index.ts` and `overlays/index.ts`, and register it in `OVERLAYS` in `src/app-shell/AppOverlays.tsx`
- [ ] 4.3 Extend `src/components/chrome/overlays/menus/branchContextMenuPolicy.ts` with `configuredRemote: string | null` (non-null only when `isRemote` and `info?.remote` matches a configured remote in `remotes`, fail-closed otherwise) and add the shared remote group (`includeRemove: false`) to `src/components/chrome/overlays/menus/BranchContextMenu.tsx`

## 5. Branch Navigator Integration (`src/components/navigation/branch-navigator/`)

- [ ] 5.1 Thread `remote: b.remote` onto `NavRefItem` in `src/components/navigation/branch-navigator/useNavigatorSections.ts`
- [ ] 5.2 Compute `commonRemote` per node in `src/components/navigation/branch-navigator/refTree.ts` and emit `remoteOwner` on `NavItemKind.Group` in `navItems.ts` only when the parent path is neither the remote's name nor inside it (supporting slashed remote names, prefix-overlapping remotes, and single-child collapsed chains, excluding nested branch-prefix subfolders and multi-remote groups)
- [ ] 5.3 Add optional `onContextMenu` prop to `src/components/navigation/branch-navigator/rows/TreeGroupRow.tsx` and wire it in `BranchNavigator.tsx` when `item.remoteOwner` matches a configured remote
- [ ] 5.4 Add "Add remote…" entry points: `+` action button on the `Remotes` `SectionHeader` in `All` view (when the `Remotes` section is shown), standalone `NavItemKind.AddRemote` top action row in the dedicated `Remotes` tab when non-empty (`navItems.ts` + `BranchNavigator.tsx`), and empty-state button in `NavEmptyState.tsx` when `category === NavCategory.Remotes && query === ""` (routing `category === NavCategory.Remotes` to `NavEmptyState` even when `isEmpty` is true)

## 6. Repository Settings → Remotes Panel & Protocol Switcher

- [ ] 6.1 Create `src/components/chrome/repo-settings/remotes-panel/RemoteProtocolSwitch.tsx` wrapping `SegmentedControl` for HTTPS / SSH selection, remembering the last `{ before, after }` conversion to restore the exact previous URL on an unedited toggle-back, and rendering the optional non-default SSH port check hint
- [ ] 6.2 Integrate `RemoteProtocolSwitch` into `RemoteEditor.tsx` (passing `evaluated.inferredWebRoot` and the draft `forge` override) and `AddRemoteForm.tsx` (passing `effectiveRemoteInfo` of the typed URL), never a web root from the saved remote, immediately rewriting the URL input on toggle while keeping it editable and disabled on empty/invalid/redacted/query-or-fragment/unsupported URLs
- [ ] 6.3 Lift/connect edit and add-form open state in `RemotesPanel.tsx`, `RemoteRow.tsx`, and `AddRemoteForm.tsx` to consume `repoSettingsRemotesIntent` once `!loading && !error`, focus its input, scroll the expanded row or add form into view in a post-expansion effect, and clear the intent (silently clearing if the remote no longer exists)

## 7. Localization (`src/lib/i18n/locales/`)

- [ ] 7.1 Add all new UI strings (remote context menu items and header, navigator Add remote labels/aria, protocol toggle labels, SSH port hint, and redacted-URL error) across all 7 locales (`en`, `de`, `es`, `fr`, `ja`, `ru`, `zh-CN`) in `navigation.json`, `settings.json`, and `common.json`

## 8. Tests

- [ ] 8.1 Add unit tests in `src/lib/remoteUrlProtocol.test.ts` (and `remoteUrlRedaction.test.ts` / `remotes.test.ts` / onboarding tests) covering HTTPS ⇄ SCP SSH, explicit ports + `checkSshPort`, default `:443` / `:80` dropped, SSH port stripping, HTTPS `user@` stripping, `.git` suffix preservation, IPv6 round-trip (brackets in both directions), Gitea/Forgejo subpath from an override and inferred from the draft, override ignored for another host, query/fragment URLs, cloud + self-hosted Azure DevOps, `git://`, redacted URLs → `null` / invalid (including clone), and `detectRemoteUrl("https://***@github.com/org/repo.git")` still resolving to GitHub
- [ ] 8.2 Extend `src/components/ui/SegmentedControl.test.tsx` for `value={null}` and `disabled` (click and keyboard arrows blocked)
- [ ] 8.3 Add tests for `RemoteContextMenu` (Edit/Add intent + close + nav dismiss, Copy single vs distinct URLs, empty/redacted URL omitted, Remove confirm + shared store refresh, unconfigured remote not rendered) and extend `BranchContextMenu` / `branchContextMenuPolicy` tests for remote group (configured remote, slashed remote name, `Remove remote…` excluded, local/unconfigured fail-closed)
- [ ] 8.4 Extend `refTree.test.ts` / `navItems.test.ts` / `BranchNavigator.test.tsx` for `remoteOwner` resolution (single-remote repo root, slashed remote, single-child collapsed root, nested subfolder excluded, multi-remote parent excluded, `origin` + `origin/mirror` overlap), Add remote entry points (All header `+`, Remotes tab action row, empty state including empty/unborn repo), and unpinned `BranchNavigatorOverlay` dismissal when opening Repository settings
- [ ] 8.5 Extend `src/components/chrome/repo-settings/remotes-panel/RemotesPanel.test.tsx` and `src/store/repoRemoteActions.test.ts` / `src/store/ui.test.ts` for deep-link `{ kind: "edit", remote }` and `{ kind: "add" }`, missing-remote intent graceful clear, repo-switch reset of `repoSettingsRemotesIntent`, protocol switching + save, unedited toggle-back restoring port and username, edited toggle-back converting normally, failed save input retention, redacted `***` disabled save/toggle, and PR cache reset on default remote host/path/forge change (including fetch failure / unsupported forge, no PR load before the new `forge` is published, and the deferred-refresh fallback) and default remote removal

## 9. Verification (Definition of Done)

- [ ] 9.1 Run frontend verification inside the worktree: `bun check`, `bun run lint`, `bun run test`, `bun run test:coverage && bun run coverage`, `bun run build`, `bun run sizes`, and `bun run cycles`
- [ ] 9.2 Run Rust verification inside `src-tauri/`: `cargo check`, `cargo fmt --all -- --check`, `cargo clippy --all-targets --all-features -- -D warnings`, `cargo clippy --all-targets --no-default-features --features agent -- -D warnings`, and `cargo test`
