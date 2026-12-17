# Design

## Context

See `proposal.md` for motivation and scope.

Currently:
- Graph tag refs are enumerated locally via `libgit2` (`src-tauri/src/git/graph/refs.rs`), populating `RefLabel { name, kind: "tag", targetOid }` alongside the containing `CommitNode.id` (peeled commit). `libgit2` is compiled with `default-features = false` (no network).
- All Git network transport runs through `src-tauri/src/git/write/remotes/transport.rs` (`run_transport`), which injects server-resolved credentials via `credential_bridge::git_invocation` and executes `git` with `GIT_TERMINAL_PROMPT=0` and null stdin.
- Frontend ref pills (`src/features/graph/commit-row/refs/pills/`), navigator rows (`src/components/navigation/branch-navigator/rows/`), and dialog chips (`src/components/chrome/overlays/dialogs/RefChip.tsx`) have drifted styling and duplicated inline SVG paths; remote pills use generic `--pill` neutral surfaces that closely resemble local branch pills.

## Goals / Non-Goals

**Goals:**
- Provide a single remote-capable, bounded, stdout-only `list_remote_tags` IPC command using the existing Git transport + credential bridge.
- Cache default-remote tag OIDs in `useRepo` per session without touching the initial repo-open or graph-layout hot path, updating automatically on fetch, lazily on `TagContextMenu` open, explicitly via a navigator Tags refresh action, and optimistically on local tag writes.
- Unify local vs. remote visual tokens and iconography across graph pills, `CombinedRefPill`, `TagContextMenu`, `BranchRow`, and `RefChip` in both light and dark themes.
- Keep every touched Rust and React file safely below GitLane's 400-line `bun run sizes` ceiling.

**Non-Goals:**
- Multi-remote simultaneous polling or per-remote tag matrix UI (initial scope targets `defaultRemoteName(remotes)`).
- Disk persistence of remote tag snapshots across restarts.
- Modifying `git/graph/` layout logic in Rust or adding graph layout math to JS.
- Adding new Tauri plugins or third-party dependencies (`docs/tauri-plugin-decisions.md` unchanged).

## Decisions

### 1. Engine choice: Real `git` CLI (`git ls-remote --tags --quiet`)
- **Decision:** Implement remote tag listing under `src-tauri/src/git/write/remotes/remote_tags.rs` using the user's `git` binary through `transport.rs`.
- **Rationale:** `git2` has no network transport enabled (`default-features = false`), and `git ls-remote` honors SSH config, credential helpers, and GitLane's `credential_bridge` identically to `fetch` and `check_remote_access`.
- **Alternative considered:** Extending `fetch` output parsing — rejected because `git fetch` only reports changed/new tags, never the full remote tag set, so unchanged synced tags vs. unpushed local tags cannot be distinguished.

### 2. Stdout-only transport runner & strict line parsing
- **Decision:** Add `run_transport_stdout` in `src-tauri/src/git/write/remotes/transport.rs` backed by `cli::run_git_env_stdout` (instead of `run_git_env_redacted`, which merges stdout + stderr), and run `git ls-remote --tags --quiet <remote>`.
- **Parsing rules:**
  - Accept only lines matching `<hex_oid>\trefs/tags/<rest>` where `<hex_oid>` is 40 or 64 ASCII hex digits (SHA-1 or SHA-256).
  - If `<rest>` ends with `^{}`, strip `^{}` and store `peeled_oid = Some(oid)` on that tag's entry; otherwise store `oid`.
  - Cap unique tag names at `MAX_REMOTE_TAGS = 5_000`. Once the cap is reached, ignore new tag names and set `truncated = true` (still attaching `^{}` peeled OIDs for already-accepted tags).
  - Reject `.` and option-like remote names (`ensure_operand(remote)?`) before spawning Git.
- **Rationale:** Separating stdout from stderr prevents SSH banners, MOTDs, or Git advisories from corrupting parsed tag names; capping honors `ipc/commands`'s bounded-list invariant.

### 3. Four-layer IPC lockstep + remote-capable classification
1. **Impl:** `src-tauri/src/git/write/remotes/remote_tags.rs` (`list_remote_tags`) + `run_transport_stdout` in `transport.rs`, re-exported from `git/write/remotes.rs`.
2. **Command + handler + remote dispatch:**
   - `#[cfg_attr(feature = "desktop", tauri::command)] pub async fn list_remote_tags(path: String, remote: Option<String>, auth: Option<GitTransportAuthRef>) -> Result<RemoteTagList, CommandError>` in `src-tauri/src/commands/remotes.rs` using `blocking(move || ...)` and `transport_cred(..., RemoteTransportDirection::Fetch, auth.as_ref())`. Resolve `remote` via `push_remote_or_default` (or explicit default-remote helper rejecting `.`).
   - Register in `generate_handler!` in `src-tauri/src/lib.rs`.
   - Add `remotes::list_remote_tags(path, remote, auth)` to `REMOTE_COMMANDS` in `src-tauri/src/agent/dispatch.rs` (`without_accounts` already strips `auth` for remote SSH sessions so the server uses its own credentials).
3. **Serde types:** Add `RemoteTagEntry { oid: String, peeled_oid: Option<String> }` and `RemoteTagList { remote: String, tags: BTreeMap<String, RemoteTagEntry>, truncated: bool }` in `src-tauri/src/git/types/refs.rs` (`#[serde(rename_all = "camelCase")]`), mirrored in `src/lib/api/git/types/refs.ts` and validated by `remoteTagListSchema` in `src/lib/api/schemas/refs.ts`.
4. **TS API:** Add `remotesApi.listRemoteTags(path, remote?, auth?)` in `src/lib/api/git/remotes.ts`.

### 4. Pure tag status classification (`src/lib/tagRemoteStatus.ts`)
- **Status union:** `TagRemoteStatus = "synced" | "localOnly" | "diverged" | "unknown"`.
- **Classification logic:** Given `(name, refOid, commitOid, remoteTagsState)`:
  - If `remoteTagsState.remote === null` or `remoteTagsState.tags === null` (not yet queried or failed with no snapshot): return `"unknown"`.
  - Look up `entry = remoteTagsState.tags[name]`:
    - If found: compare `refOid ? entry.oid === refOid : (entry.peeledOid ?? entry.oid) === commitOid`. Match → `"synced"`, mismatch → `"diverged"`.
    - If absent: return `remoteTagsState.truncated ? "unknown" : "localOnly"`.
- **Rationale:** Comparing `refOid` against `entry.oid` matches both lightweight tags (where `refOid === commitOid`) and annotated tags (where `refOid === tagObjectOid`), accurately detecting re-annotated or moved tags that `git push` would reject. Treating absent tags in a truncated snapshot as `"unknown"` avoids false "local-only" labels on huge repos.

### 5. Zustand store & non-blocking async probe (`useRepo` + `src/store/repoTagRemoteStatus.ts`)
- **Store state:** Add `remoteTags: RemoteTagsState` to `RepoDataState` (`src/store/repoTypes/data.ts`):
  ```ts
  export interface RemoteTagsState {
    remote: string | null;
    status: "idle" | "loading" | "ready" | "error";
    tags: Record<string, RemoteTagEntry> | null;
    truncated: boolean;
    checkedAt: number | null;
    error: string | null;
  }
  ```
  Reset to idle on repository switch (`repoDataWipe` / `publishRepoSwitch`); preserve across local `refresh()` cycles so working-tree or commit changes don't wipe tag badges.
- **Coalesced probe (`src/store/repoTagRemoteStatus.ts`):** Modeled directly on `src/store/repoWorktreeDirty.ts`:
  - Runs **outside** `trackNet` because `ls-remote` is read-only and must not fail or block when `netOps > 0` (e.g., during or right after a fetch).
  - Coalesces concurrent calls for the same `(repoPath, remote)` onto one in-flight promise.
  - Guards state writes with `repoStillDisplayed(get, owner)` and verifies `defaultRemoteName(get().remotes) === remote`.
  - On failure: sets `status: "error"` and records the redacted message while preserving any prior `tags` snapshot if one existed; never raises a toast or interactive prompt.
- **Triggers:**
  1. `repoWriteActions/remotes.ts` (`fetch`): after foreground or quiet auto-fetch succeeds, if the repo has a configured remote and local tags exist (or a snapshot was previously loaded), fire-and-forget `refreshRemoteTags({ force: true })`.
  2. `TagContextMenu`: on mount, if `remoteTags.status === "idle"` and a remote is configured, call `refreshRemoteTags()` lazily.
  3. Navigator Tags section header (`All` view) & top of dedicated `Tags` tab: manual refresh button calls `refreshRemoteTags({ force: true })`.
- **Optimistic updates (`src/store/repoWriteActions/tags.ts`):**
  - `pushTag`: on success to `remote === remoteTags.remote` while `remoteTags.tags !== null`, upsert `name` using the tag's `refOid` / `commitOid` found in `get().graph`.
  - `deleteTag(..., alsoRemote = true)`: on remote delete success for `remote === remoteTags.remote`, delete `name` from `remoteTags.tags`.
  - `createTagAt` / `createAnnotatedTagAt`: no mutation needed — once the refreshed graph includes the new tag, `classifyTagRemoteStatus` immediately evaluates it against `remoteTags.tags`.

### 6. Visual language, CSS tokens, and icon unification
- **Remote tokens (`src/App.css`):** Define paired dark (`.gp-root`) and light (`.gp-root:not(.dark)`) tokens using a cool slate-blue hue that stays distinct from `--accent` (HEAD), `--theirs` (conflicts), and amber (tags):
  - `--pill-remote-bg`, `--pill-remote-bd`, `--pill-remote-text`, `--pill-remote-prefix`, `--pill-remote-chip-bg`.
- **Remote branch pills (`RefPill` / `refPillModel.ts`):**
  - Replace neutral `--pill` styling with `bg-[var(--pill-remote-bg)] border border-[var(--pill-remote-bd)] text-[color:var(--pill-remote-text)]`.
  - Split remote ref labels via `splitRemoteRefName(name, remoteNames)` (delegating to `remoteNameForUpstream` in `src/lib/remoteAccounts.ts` so slashed remote names split accurately) and render the `<remote>/` prefix in `text-[color:var(--pill-remote-prefix)]`.
- **`CombinedRefPill`:** Update non-current trailing remote chip to `bg-[var(--pill-remote-chip-bg)] text-[color:var(--pill-remote-text)]` and use shared `CloudIcon` (`h-2.5 w-2.5`).
- **`RefChip`:** Style `kind === "remote"` with `--pill-remote-bg` / `--pill-remote-bd` / `--pill-remote-text` instead of neutral `--chip`.
- **Tag pills & rows:**
  - `unknown`: unchanged solid amber pill.
  - `synced`: solid amber pill + compact trailing `CloudIcon` (`h-2.5 w-2.5`).
  - `localOnly`: dashed amber border (`border-dashed`) + subtle `CloudOffIcon` (`h-2.5 w-2.5`) so unpushed tags are immediately scannable alongside pushed tags.
  - `diverged`: amber pill + `WarningIcon` (`h-2.5 w-2.5`) with diverged tooltip.
  - `TagContextMenu`: pass a `TagContextStatusHeader` to `MenuPanel`'s existing `heading` prop (showing remote status + refresh/retry button), and add an optional `emphasis?: "accent"` (or `trailing` badge + accent text) on `MenuItem` so "Push tag to `<remote>`" stands out for `localOnly` / `diverged` tags without violating destructive-button rules.
- **Icon unification:** Replace inline SVG paths in `PillGlyph.tsx`, `RowGlyph.tsx`, and `CombinedRefPill.tsx` with `CloudIcon`, `TagIcon`, `GitBranchIcon`, `TreeIcon`, and `CheckIcon` from `@/components/ui/icons`.

### 7. Size-ceiling plan (`bun run sizes` — 400-line cap)
Several touched files sit in the 250–350 line look/split band:
- `src-tauri/src/commands/remotes.rs` (349 lines): keep `list_remote_tags` handler thin (~20 lines) and house all parsing/execution in new `src-tauri/src/git/write/remotes/remote_tags.rs`.
- `src/store/repoWriteActions/remotes.ts` (347 lines): add only a 2-line post-fetch call into new `src/store/repoTagRemoteStatus.ts`.
- `src/components/navigation/branch-navigator/BranchNavigator.tsx` (307 lines) & `rows/BranchRow.tsx` (274 lines): extract `TagRemoteRefreshButton.tsx` and `TagStatusBadge.tsx` as focused siblings; extract `TagContextStatusHeader.tsx` alongside `TagContextMenu.tsx`.
- `src/components/navigation/branch-navigator/navItems.ts` (340 lines): keep the Tags header/tab refresh flag minimal (~15 lines).

## Risks / Trade-offs

- **[SSH remotes with uncached passphrases may hang or fail under `ls-remote`] → Mitigation:** Git runs with `GIT_TERMINAL_PROMPT=0` and null stdin (`write/cli/command.rs`); silent triggers never pop dialogs or error toasts, degrading cleanly to `unknown` with a manual retry button in `TagContextMenu`.
- **[Repositories with > 5,000 remote tags hit the response cap] → Mitigation:** Return `truncated: true` and classify absent local tags as `unknown` (never falsely `localOnly`), while tags present within the cap still classify accurately as `synced` or `diverged`.
- **[Stale cache if a tag is pushed or deleted outside GitLane] → Mitigation:** Next `fetch` (including periodic auto-fetch) or clicking the Tags section refresh button updates the snapshot; optimistic local writes keep in-app actions instant.
- **[Graph re-renders when remote tag snapshot arrives] → Mitigation:** Subscribe `RefPill` to a narrow selector (only when `refLabel.kind === RefKind.Tag`) or read per-tag status via a tiny hook `useTagRemoteStatus` so branch pills do not re-render when `remoteTags` updates.
- **[i18n catalog parity failure] → Mitigation:** Add all new translation keys to `en` and all sibling locales (`de`, `es`, `fr`, `ru`, `zh-CN`) and verify with `catalogParity.test.ts`.
