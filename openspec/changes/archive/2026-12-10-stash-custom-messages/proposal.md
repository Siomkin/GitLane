# Proposal

## Why

Every stash GitLane creates is labelled with Git's default `WIP on <branch>: <sha> <subject>`, and there is no way to change it. With two or three stashes parked at once (task switch plus an urgent fix is normal), the Stashes list and the graph show near-identical `WIP on main: …` rows, and users pick the one to apply, pop or branch from by guessing at SHAs and times. Reported in GitHub issue #707. There is no Jira key.

## What Changes

- Stashing stays exactly as it is today: one click on the toolbar Stash button, `⌘⇧S` / `Ctrl+Shift+S`, or the WIP row menu, with no prompt.
- Every stash row (graph and branch navigator) shows a small pencil when hovered or keyboard-focused. Clicking it turns the label into an inline text field, pre-filled with the current name. `Enter` saves, `Esc` or clicking away cancels.
- The stash context menu gains **Rename…**, which opens the same inline field on that row.
- Renaming replaces the stash's label without touching its content, base commit or position in the graph. The renamed stash becomes the newest entry in the list.
- One mechanism covers both "name the stash I just made" and "rename an old one". Variants considered (dialog on every stash, timed toast) are recorded in design.md.

Touches Rust (one new write op), IPC (one new remote-capable command), and the frontend (store action, an inline-rename field shared by two row components, menu item, i18n). The existing `stash` command does not change.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `worktrees/stashes`: adds requirements for renaming a stash in place, keeping its content, and never losing it on failure; pins that creating a stash stays one step.

## Non-goals

- A message prompt or dialog when creating a stash.
- Custom messages for the per-file "Stash this file" pathspec stash.
- New stash options (keep-index, staged-only, exclude untracked).
- Editing a stash's content, base, or untracked set; reordering the stash stack.
- A dedicated rename keyboard shortcut.
- Inline rename for anything other than stashes (branches, tags).

## Risk

- **Losing a stash during rename.** Rename must create the relabelled entry before removing the old one, under the existing stash write lock, so a failure at any step leaves the original stash in place.
- **Argument injection.** The new label is user text passed to `git`; it must always travel as the value of `-m`, never as a free argument.
- **Accidental writes.** Clicking away from the field cancels instead of saving, so a stray click never rewrites a stash.
- No secrets, auth, or credential paths are involved.

## Impact

- Rust: new `src-tauri/src/git/write/stash_rename.rs` (keeps `stashes.rs` under the 400-line ceiling), reusing `lock_stash_writes`, `stash_ref_for_oid` and `drop_stash_by_oid` from the stash modules and the `-m` argument pattern in `git/write/worktrees/stash.rs`; `commands/commits.rs`; `lib.rs` `generate_handler!`; `agent/dispatch.rs` remote classification.
- Frontend: `src/lib/api/git/commits.ts`, `src/store/repoWriteActions/stashes.ts`, `src/features/graph/StashRows.tsx`, `src/components/navigation/branch-navigator/rows.tsx` (`StashRow`), `StashContextMenu.tsx`, a small shared inline-rename field, locale files.
- Copy the existing stash row context-menu wiring and the `runOp` pattern used by `dropStash`.
