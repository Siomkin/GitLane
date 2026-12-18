# Proposal

- **Issue / Tracker:** GitHub `Siomkin/GitLane#763` (no Jira `GL-xx` key)
- **Processes touched:** Rust backend (`src-tauri/`), IPC (4-layer lockstep + remote-capable `gitlane-agent` dispatch), React/TypeScript frontend (`src/`, CSS tokens, i18n locales)
- **Specs:**
  - `openspec/specs/refs/tag-remote-status/spec.md` (new)
  - `openspec/specs/graph/ref-pills/spec.md` (new)

## Why

Local and remote Git refs are currently hard to tell apart at a glance in GitLane. First, tags have no remote-presence state at all—after creating or pushing a tag, its graph pill, navigator row, and context menu look identical before and after push (even `src/store/repoWriteActions/tags.ts` notes that the toast is the only signal a tag reached the remote). Second, remote-tracking branch pills share the same shape, border, and unstyled `<remote>/` prefix as local branch pills, with low surface contrast against local pills and subtle remote chips on `CombinedRefPill`, while icon SVGs are duplicated across graph pills, navigator rows, and dialog `RefChip`s. Addressing both together establishes one coherent "local vs. remote" visual language across tags and branches.

## What Changes

1. **On-demand remote tag inspection (`list_remote_tags` IPC command):**
   - Add a read-only, remote-capable Tauri command `list_remote_tags(path, remote?, auth?)` that runs `git ls-remote --tags --quiet <remote>` against the default remote's **fetch** endpoint via `git/write/remotes/` in an explicitly non-interactive transport mode with a bounded execution timeout (stdout-only parsing of `<oid>\trefs/tags/<name>` and `<peeled_oid>\trefs/tags/<name>^{}`, capped at a bounded tag limit with a `truncated` flag, plus a `pushMatchesFetch` indicator comparing effective fetch vs. push endpoints).
   - Register across all 4 IPC layers (`git/write/remotes/`, `commands/remotes.rs` + `lib.rs`, `git/types/`, `src/lib/api/git/remotes.ts` + Zod schema) and classify as remote-capable in `src-tauri/src/agent/dispatch.rs`.
2. **Session-scoped tag remote status store & triggers:**
   - Maintain a per-session remote tag snapshot representing the repository's default remote's **fetch** endpoint in `useRepo`, comparing local tag `targetOid` and peeled commit `oid` against remote entries to classify each tag into `synced`, `localOnly`, `diverged`, or `unknown`.
   - Populate lazily without blocking repo open or graph rendering: piggyback on `fetch` (foreground and background auto-fetch), trigger on `TagContextMenu` open when unqueried, and offer an explicit refresh button in the branch navigator's Tags section.
   - Apply instant optimistic updates on `createTagAt`, `createAnnotatedTagAt`, `pushTag`, and `deleteTag(..., alsoRemote=true)` for the default remote only when the remote's effective push endpoint matches its fetch endpoint, guard in-flight refreshes against overwriting newer tag mutations, and clear stale snapshot data to `unknown` (with retry in the menu) on offline or auth errors.
3. **Tag remote status UI:**
   - Graph tag pills (`RefPill` / `refPillModel.ts`): show a compact remote-status indicator once queried (`synced` cloud glyph, `localOnly` subtle local/dashed treatment, `diverged` warning glyph; `unknown` keeps the existing neutral amber pill without false local-only badges).
   - `TagContextMenu`: show a status header block via `MenuPanel`'s `heading` slot (e.g. "Pushed to `origin`", "Local only — not on `origin`", "Diverged from `origin`" with an explanation that a normal push will be rejected, or loading/unavailable + Retry) and emphasize the Push action only when a tag is `localOnly`.
   - Branch navigator (`BranchRow`, `BranchNavigator`, `navItems.ts`, `SectionHeader`): render a compact tag status indicator on tag rows when known, plus a right-aligned refresh/check control on the Tags section header (`All` view) and top of the dedicated `Tags` category tab.
4. **Branch pill local/remote visual distinction & unified ref iconography:**
   - Introduce dedicated light/dark remote-pill surface and border CSS tokens in `src/App.css` so remote branch pills are immediately distinguishable from local branch pills without colliding with `--accent` (HEAD), `--theirs` (conflicts), or tag amber.
   - Render remote branch pill names with a visually dimmed `<remote>/` prefix (resolved by longest configured remote name, handling slashed remote names) and an emphasized branch leaf.
   - Strengthen the trailing remote cloud chip contrast on non-current `CombinedRefPill`s and style `RefChip` `"remote"` distinctly from neutral `"commit"`/`"worktree"` chips.
   - Unify icon usage by replacing inline cloud/branch/tag SVGs in `PillGlyph.tsx`, `RowGlyph.tsx`, and `CombinedRefPill.tsx` with shared icons from `src/components/ui/icons.tsx`.

## Capabilities

### New Capabilities
- `refs/tag-remote-status`: On-demand remote tag listing (`list_remote_tags`), session-cached tag remote classification (`synced` / `localOnly` / `diverged` / `unknown`), fetch/context-menu/manual refresh triggers, optimistic tag-write cache updates, and status surfacing in graph tag pills, `TagContextMenu`, and the branch navigator.
- `graph/ref-pills`: Distinct local vs. remote visual styling for graph branch pills (`RefPill`, `CombinedRefPill`) and dialog `RefChip`s, dimmed `<remote>/` prefix rendering on remote branch pills, and unified ref iconography across graph pills, navigator rows, and chips.

### Modified Capabilities
- *(None — existing `refs/navigator`, `graph/layout`, and `ipc/commands` requirements remain unchanged; the new `list_remote_tags` command complies with existing `ipc/commands` invariants.)*

## Non-goals

- Querying every configured remote simultaneously or displaying a multi-remote tag status matrix (initial scope tracks the default remote only; the store shape leaves room for per-remote entries later).
- Persisting remote tag snapshots to disk across app restarts or running `ls-remote` inside the graph layout / initial repo-open hot path.
- Changing Git's `fetch` tag-clobber tolerance (`git/write/remotes/fetch.rs`) or adding force-push tag actions.
- Adding any new Tauri plugin, npm/bun dependency, or icon library.
- Redesigning commit graph lane colors, worktree pills, or stash badges.

## Precedents & Patterns to Copy

- **Rust `ls-remote` & transport auth:** Follow `src-tauri/src/git/write/remotes/check.rs` (`check_remote_access`), `transport.rs` (`run_transport`), `cli/runners.rs` (`run_git_env_stdout` for stdout-only parsing), and `commands/remotes.rs` (`push_tag` / `transport_cred`).
- **Frontend best-effort secondary probe:** Follow `src/store/repoWorktreeDirty.ts` (`probeDirtyWorktrees`) for fire-and-forget coalescing, repo-owner guards (`repoStillDisplayed`), and silent failure handling outside the `trackNet` writer mutex.
- **Navigator section action:** Follow `showSweep` / `sweepAction` in `src/components/navigation/branch-navigator/BranchNavigator.tsx`, `navItems.ts`, and `SectionHeader.tsx`.
- **Dimmed ref prefix & remote name resolution:** Follow `HighlightedPrefixedLabel` in `BranchRow.tsx` and `remoteNameForUpstream` / `defaultRemote` in `src/lib/remoteAccounts.ts`.
- **Shared glyphs:** Reuse `CloudIcon`, `CloudOffIcon`, `BranchIcon`, `TagIcon`, `RefreshIcon`, `WarningIcon`, `TreeIcon`, and `CheckIcon` from `src/components/ui/icons.tsx`.

## Security, Secrets & IPC Risk

- **No secrets cross IPC or enter Zustand:** `list_remote_tags` accepts only the non-secret `Option<GitTransportAuthRef>` (same as `fetch` and `check_remote_access`). Credentials are resolved server-side via `transport_cred(..., RemoteTransportDirection::Fetch, auth.as_ref())` and injected through `credential_bridge::git_invocation`. Only `approve_https_credential`, `save_provider_token`, and `answer_ssh_prompt` may ever accept a user-entered secret.
- **Remote SSH repos (`gitlane-agent`):** `list_remote_tags` is registered in `agent/dispatch.rs`; `without_accounts` strips `auth` so the remote host uses its own credentials.
- **Non-interactive execution, timeout & redaction:** `list_remote_tags` runs in an explicitly non-interactive transport mode (`GIT_TERMINAL_PROMPT=0`, null stdin, `SSH_ASKPASS=""`, `SSH_ASKPASS_REQUIRE=never`, `GIT_ASKPASS=""` and `-c core.askPass=` unless `TransportCredential::ProviderToken` is active, and SSH `BatchMode=yes` when no custom SSH command is configured) with a bounded execution timeout, and all failures cross IPC through `CommandError` with secret redaction. Silent probes never trigger interactive auth dialogs or error toasts.
- **Option injection:** Validate `remote` with `ensure_operand` and reject `.` pseudo-remote before invoking `git ls-remote`.

## Impact

- **Backend (`src-tauri/`):** `src/git/write/remotes/` (new `tags.rs` or `ls_remote.rs` + `transport.rs` stdout helper), `src/git/types/refs.rs` (or `remote.rs`), `src/commands/remotes.rs`, `src/lib.rs`, `src/agent/dispatch.rs`.
- **Frontend (`src/`):** `src/lib/api/git/remotes.ts`, `src/lib/api/git/types/`, `src/lib/api/schemas/`, `src/store/repoTypes/`, `src/store/repoTagRemoteStatus.ts` (new), `src/store/repoWriteActions/remotes.ts` & `tags.ts`, `src/store/repoLifecycle/publishSwitch.ts`, `src/features/graph/commit-row/refs/pills/` (`refPillModel.ts`, `RefPill.tsx`, `CombinedRefPill.tsx`, `PillGlyph.tsx`), `src/components/chrome/overlays/menus/TagContextMenu.tsx`, `src/components/chrome/overlays/dialogs/RefChip.tsx`, `src/components/navigation/branch-navigator/` (`BranchNavigator.tsx`, `navItems.ts`, `rows/BranchRow.tsx`, `rows/RowGlyph.tsx`), `src/App.css`, and all 6 locale catalogs under `src/lib/i18n/locales/`.
