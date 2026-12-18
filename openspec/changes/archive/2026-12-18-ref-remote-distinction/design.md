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

### 2. Non-interactive stdout-only transport runner, timeout & strict line parsing
- **Decision:** Add `run_transport_stdout_non_interactive` in `src-tauri/src/git/write/remotes/transport.rs` backed by a timeout-bounded stdout-only runner (`run_git_env_stdout_with_timeout` in `cli/runners.rs`, using `REMOTE_TAG_PROBE_TIMEOUT = Duration::from_secs(15)` and killing/reaping the child on expiry), and run `git ls-remote --tags --quiet <remote>` against the remote's **fetch** endpoint.
- **Non-interactive transport guards:**
  - Inherit `GIT_TERMINAL_PROMPT=0` and `Stdio::null()` stdin from `cli/command.rs`.
  - Always set `SSH_ASKPASS=""` and `SSH_ASKPASS_REQUIRE=never` so OpenSSH never spawns an external askpass dialog.
  - Unless `cred` is `TransportCredential::ProviderToken` (which uses GitLane's own non-interactive brokered `GIT_ASKPASS`), also set `GIT_ASKPASS=""` and prepend `-c core.askPass=` so inherited or configured askpass helpers cannot pop GUI prompts.
  - When neither `GIT_SSH_COMMAND` nor configured `core.sshCommand` is set, prepend `-c core.sshCommand="ssh -o BatchMode=yes -o ConnectTimeout=10"` so SSH fails immediately instead of prompting for passphrases or host-key confirmation (preserving custom user SSH wrappers while still bounding them with `SSH_ASKPASS_REQUIRE=never`, null stdin, and the hard timeout).
- **Parsing rules:**
  - Accept only lines matching `<hex_oid>\trefs/tags/<rest>` where `<hex_oid>` is 40 or 64 ASCII hex digits (SHA-1 or SHA-256).
  - If `<rest>` ends with `^{}`, strip `^{}` and store `peeled_oid = Some(oid)` on that tag's entry; otherwise store `oid`.
  - Cap unique tag names at `MAX_REMOTE_TAGS = 5_000`. Once the cap is reached, ignore new tag names and set `truncated = true` (still attaching `^{}` peeled OIDs for already-accepted tags).
  - Reject `.` and option-like remote names (`ensure_operand(remote)?`) before spawning Git.
  - Compute `push_matches_fetch: bool` by comparing the effective fetch endpoint (`git remote get-url <remote>`) against `effective_push_endpoints(repo, remote)` in `git/write/remotes/config.rs` (`true` only when there is exactly one effective push endpoint and it equals the effective fetch endpoint, accounting for `pushurl`, `insteadOf`, and `pushInsteadOf` rewrites).
- **Rationale:** Separating stdout from stderr prevents SSH banners, MOTDs, or Git advisories from corrupting parsed tag names; explicit non-interactive env/config plus a hard timeout guarantees background probes never prompt or hang; capping honors `ipc/commands`'s bounded-list invariant; and computing `push_matches_fetch` in Rust via Git's own effective URL resolution ensures optimistic push/delete updates never misrepresent a split-endpoint remote.

### 3. Four-layer IPC lockstep + remote-capable classification
1. **Impl:** `src-tauri/src/git/write/remotes/remote_tags.rs` (`list_remote_tags`) + `run_transport_stdout_non_interactive` in `transport.rs` + `run_git_env_stdout_with_timeout` in `cli/runners.rs`, re-exported from `git/write/remotes.rs`.
2. **Command + handler + remote dispatch:**
   - `#[cfg_attr(feature = "desktop", tauri::command)] pub async fn list_remote_tags(path: String, remote: Option<String>, auth: Option<GitTransportAuthRef>) -> Result<RemoteTagList, CommandError>` in `src-tauri/src/commands/remotes.rs` using `blocking(move || ...)` and `transport_cred(..., RemoteTransportDirection::Fetch, auth.as_ref())`. Resolve `remote` via `push_remote_or_default` (or explicit default-remote helper rejecting `.`).
   - Register in `generate_handler!` in `src-tauri/src/lib.rs`.
   - Add `remotes::list_remote_tags(path, remote, auth)` to `REMOTE_COMMANDS` in `src-tauri/src/agent/dispatch.rs` (`without_accounts` already strips `auth` for remote SSH sessions so the server uses its own credentials).
3. **Serde types:** Add `RemoteTagEntry { oid: String, peeled_oid: Option<String> }` and `RemoteTagList { remote: String, tags: BTreeMap<String, RemoteTagEntry>, truncated: bool, push_matches_fetch: bool }` in `src-tauri/src/git/types/refs.rs` (`#[serde(rename_all = "camelCase")]`), mirrored in `src/lib/api/git/types/refs.ts` and validated by `remoteTagListSchema` in `src/lib/api/schemas/refs.ts`.
4. **TS API:** Add `remotesApi.listRemoteTags(path, remote?, auth?)` in `src/lib/api/git/remotes.ts`.

### 4. Pure tag status classification (`src/lib/tagRemoteStatus.ts`)
- **Status union:** `TagRemoteStatus = "synced" | "localOnly" | "diverged" | "unknown"`.
- **Classification logic:** Given `(name, refOid, commitOid, remoteTagsState)`:
  - If `remoteTagsState.remote === null`, `remoteTagsState.status === "error"`, or `remoteTagsState.tags === null` (not yet queried or failed): return `"unknown"`.
  - Look up `entry = remoteTagsState.tags[name]`:
    - If found: compare `refOid ? entry.oid === refOid : (entry.peeledOid ?? entry.oid) === commitOid`. Match → `"synced"`, mismatch → `"diverged"`.
    - If absent: return `remoteTagsState.truncated ? "unknown" : "localOnly"`.
- **Rationale:** Comparing `refOid` against `entry.oid` matches both lightweight tags (where `refOid === commitOid`) and annotated tags (where `refOid === tagObjectOid`), accurately detecting re-annotated or moved tags that `git push` would reject. Treating absent tags in a truncated snapshot as `"unknown"` avoids false "local-only" labels on huge repos, and returning `"unknown"` on `"error"` ensures stale data is never presented as authoritative.

### 5. Zustand store & non-blocking async probe (`useRepo` + `src/store/repoTagRemoteStatus.ts`)
- **Endpoint semantics:** `remoteTags` always represents the default remote's **fetch** endpoint (matching `git ls-remote <remote>` and `git fetch <remote>`).
- **Store state:** Add `remoteTags: RemoteTagsState` to `RepoDataState` (`src/store/repoTypes/data.ts`):
  ```ts
  export interface RemoteTagsState {
    remote: string | null;
    status: "idle" | "loading" | "ready" | "error";
    tags: Record<string, RemoteTagEntry> | null;
    truncated: boolean;
    pushMatchesFetch: boolean;
    checkedAt: number | null;
    error: string | null;
  }
  ```
  Reset to idle on repository switch (`repoDataWipe` / `publishRepoSwitch`); preserve across local `refresh()` cycles so working-tree or commit changes don't wipe tag badges.
- **Coalesced probe & mutation generation guard (`src/store/repoTagRemoteStatus.ts`):** Modeled directly on `src/store/repoWorktreeDirty.ts`:
  - Runs **outside** `trackNet` because `ls-remote` is read-only and must not fail or block when `netOps > 0` (e.g., during or right after a fetch).
  - Coalesces concurrent calls for the same `(repoPath, remote)` onto one in-flight promise.
  - Maintains a monotonic `mutationGeneration` counter (incremented on every repo switch and every successful remote tag mutation). Each probe captures `startGeneration` before awaiting `listRemoteTags`.
  - Guards state writes with `repoStillDisplayed(get, owner)`, `defaultRemoteName(get().remotes) === remote`, and `currentGeneration === startGeneration`. If a probe resolves after a newer tag mutation incremented `mutationGeneration`, its stale response is discarded and a fresh background refresh is scheduled so the snapshot converges without ever reverting a newly pushed tag to `localOnly`.
  - On failure: sets `status: "error"`, clears `tags: null`, `truncated: false`, and `pushMatchesFetch: false`, and records the redacted error message so tags fall back cleanly to `unknown` rather than retaining stale badges; never raises a toast or interactive prompt.
- **Triggers:**
  1. `repoWriteActions/remotes.ts` (`fetch`): after foreground or quiet auto-fetch succeeds, if the repo has a configured remote and local tags exist (or a snapshot was previously loaded), fire-and-forget `refreshRemoteTags({ force: true })`.
  2. `TagContextMenu`: on mount, if `remoteTags.status === "idle"` and a remote is configured, call `refreshRemoteTags()` lazily.
  3. Navigator Tags section header (`All` view) & top of dedicated `Tags` tab: manual refresh button calls `refreshRemoteTags({ force: true })`.
- **Optimistic updates (`src/store/repoWriteActions/tags.ts`):**
  - `pushTag`: on success to `remote === remoteTags.remote`, increment `mutationGeneration` and clear any in-flight coalescing slot for `(repoPath, remote)`. Apply the optimistic upsert (`name` → `refOid` / `commitOid` from `get().graph`) **only when** `remoteTags.pushMatchesFetch === true && remoteTags.tags !== null`; when `pushMatchesFetch` is `false` (split `pushurl` / rewrite / multi-push remote), leave the fetch snapshot untouched so the tag is never falsely reported as synced on the fetch endpoint.
  - `deleteTag(..., alsoRemote = true)`: on remote delete success for `remote === remoteTags.remote`, increment `mutationGeneration` and clear any in-flight coalescing slot, and delete `name` from `remoteTags.tags` **only when** `remoteTags.pushMatchesFetch === true && remoteTags.tags !== null`.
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
  - `TagContextMenu`: pass a `TagContextStatusHeader` to `MenuPanel`'s existing `heading` prop (showing remote status + refresh/retry button; for `diverged`, showing a clear warning with `WarningIcon` explaining that local and remote tag targets differ and a normal push will be rejected), and add an optional `emphasis?: "accent"` (or `trailing` badge + accent text) on `MenuItem` so "Push tag to `<remote>`" stands out **only** for `localOnly` tags without promoting an operation Git will reject or violating destructive-button rules.
- **Icon unification:** Replace inline SVG paths in `PillGlyph.tsx`, `RowGlyph.tsx`, and `CombinedRefPill.tsx` with `CloudIcon`, `TagIcon`, `GitBranchIcon`, `TreeIcon`, and `CheckIcon` from `@/components/ui/icons`.

### 7. Size-ceiling plan (`bun run sizes` — 400-line cap)
Several touched files sit in the 250–350 line look/split band:
- `src-tauri/src/commands/remotes.rs` (349 lines): keep `list_remote_tags` handler thin (~20 lines) and house all parsing/execution in new `src-tauri/src/git/write/remotes/remote_tags.rs`.
- `src/store/repoWriteActions/remotes.ts` (347 lines): add only a 2-line post-fetch call into new `src/store/repoTagRemoteStatus.ts`.
- `src/components/navigation/branch-navigator/BranchNavigator.tsx` (307 lines) & `rows/BranchRow.tsx` (274 lines): extract `TagRemoteRefreshButton.tsx` and `TagStatusBadge.tsx` as focused siblings; extract `TagContextStatusHeader.tsx` alongside `TagContextMenu.tsx`.
- `src/components/navigation/branch-navigator/navItems.ts` (340 lines): keep the Tags header/tab refresh flag minimal (~15 lines).

## Risks / Trade-offs

- **[SSH remotes with uncached passphrases or external askpass helpers may prompt or hang under `ls-remote`] → Mitigation:** `run_transport_stdout_non_interactive` explicitly disables external askpass (`SSH_ASKPASS=""`, `SSH_ASKPASS_REQUIRE=never`, `GIT_ASKPASS=""`, `-c core.askPass=` when not using GitLane's brokered `ProviderToken`), enables SSH `BatchMode=yes` + `ConnectTimeout=10` when no custom SSH command is configured, and enforces a hard `REMOTE_TAG_PROBE_TIMEOUT` (15s) that kills/reaps hung probes; silent triggers never pop dialogs or error toasts, clearing stale data to `unknown` with a manual retry button in `TagContextMenu`.
- **[Repositories with > 5,000 remote tags hit the response cap] → Mitigation:** Return `truncated: true` and classify absent local tags as `unknown` (never falsely `localOnly`), while tags present within the cap still classify accurately as `synced` or `diverged`.
- **[Stale cache if a tag is pushed or deleted outside GitLane] → Mitigation:** Next `fetch` (including periodic auto-fetch) or clicking the Tags section refresh button updates the snapshot; optimistic local writes keep in-app actions instant.
- **[Graph re-renders when remote tag snapshot arrives] → Mitigation:** Subscribe `RefPill` to a narrow selector (only when `refLabel.kind === RefKind.Tag`) or read per-tag status via a tiny hook `useTagRemoteStatus` so branch pills do not re-render when `remoteTags` updates.
- **[i18n catalog parity failure] → Mitigation:** Add all new translation keys to `en` and all sibling locales (`de`, `es`, `fr`, `ru`, `zh-CN`) and verify with `catalogParity.test.ts`.
