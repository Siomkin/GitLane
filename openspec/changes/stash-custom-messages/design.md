# Design

## Context

See proposal.md for motivation; behaviour is in `specs/worktrees/stashes/spec.md`.

- Whole-tree stash today: `stash` command → `git::write::stashes::stash_expected` → `push_stash(["stash", "push", "--include-untracked"])`. **Unchanged by this change.**
- `stash_list_capped` reads `git stash list --format=%H%x1f%P%x1f%ct%x1f%s`. The label shown is the stash **commit subject** (`%s`), not the reflog subject (`%gs`), and the graph slots a stash by its committer time (`%ct`).
- Stash mutations are serialised by `lock_stash_writes` (per commondir); oid → `stash@{n}` resolution is `stash_ref_for_oid` / `drop_stash_by_oid`.
- Stash rows: graph `StashRow` in `src/features/graph/StashRows.tsx` is a single `<button>` (select on click, menu on right-click); navigator `StashRow` lives in `src/components/navigation/branch-navigator/rows.tsx`. Both already open `MenuKind.Stash` on right-click.
- `git/write/stashes.rs` is 365 lines against the 400-line ceiling (`bun run sizes`).

## Goals / Non-Goals

**Goals:**
- Keep stashing a single step; add naming as an opt-in action on the stash itself.
- One rename mechanism shared by graph row, navigator row, and context menu.
- Rename that cannot lose a stash, built from Git CLI plumbing only.

**Non-Goals:**
- Preserving a renamed stash's index in the stack (see Decisions → rename ordering).
- A generic inline-edit primitive for branches/tags (the field is shaped so it could be reused later, not generalised now).

## Decisions

### UX: one-click stash + inline rename on the row (Variant B)
Three variants were compared on the design board:
- **A — dialog on every stash.** Discoverable, names at creation, but adds a modal to every stash, including the majority never named, and needs a create dialog plus a rename path.
- **B — one click, hover pencil renames inline (chosen).** Zero cost when you don't name; the control sits on the label you want to change; one mechanism for new and old stashes; the `stash` command is untouched.
- **C — one click, timed "Name it" toast.** Breaks the "routine stash is silent" rule, typing into a timed toast is stressful, and it still needs B for later renames.

Interaction details:
- Pencil (`aria-label="Rename stash"`) is visible while the row is hovered **or** has focus-within, so keyboard users can Tab to it. The context menu's Rename… is the second route.
- Field shows the branch prefix (`On main:`) as fixed muted text before the input; the input holds the human part, pre-selected.
- `Enter` → save if trimmed value is non-empty and differs; `Esc` or blur → cancel. Blur cancels rather than saves so a stray click never rewrites a stash.
- While saving the input is read-only with a spinner; on error the field closes, the old label is shown, and the error toasts through the existing `runOp` path.
- Only one row edits at a time: editing state lives in `useUi` as `renamingStashOid: string | null`, so the context menu, graph and navigator agree and opening another closes the first.

*Rejected:* double-click the label to edit — a graph row click already selects and a double-click is easy to trigger by accident; it also hides the feature.

### Graph row structure
`StashRow` is a `<button>`, and a button cannot contain another button. Change the row root to a `div` with `role="button"`, `tabIndex={0}` and the existing key handling, and render the pencil as a real `<button>` inside it that stops propagation. When editing, the row renders the inline field instead of the message text and suspends its own Enter/Space handling. Same pattern in the navigator row.

### Shared inline field
A small `StashRenameField` component (prefix + input + key/blur handling), placed with the navigation/graph feature that owns stash rows, used by both rows. No new store; no new overlay.

### Engine
Write → Git CLI through `git/write/`. Nothing in libgit2. No new dependency, plugin or capability.

### Rename: rewrite the stash commit, store, then drop
New `git/write/stash_rename.rs`, `pub fn stash_rename(repo, oid, message) -> Result<String, String>`:

1. Take `lock_stash_writes`. Resolve `oid` with `stash_ref_for_oid` — fails cleanly if the stash is gone.
2. Read the old commit: tree, parents (2 or 3), author/committer name, email, date, subject (`git log -1 --format=…`).
3. Normalise the name (trim, newlines → spaces); empty → error. Subject: if the old one starts with `On <b>: ` or `WIP on <b>: `, the new subject is `On <b>: <name>`; otherwise `<name>`. Unchanged subject → return early, no write.
4. `git commit-tree --no-gpg-sign <tree> -p P1 -p P2 [-p P3] -m <subject>` with `GIT_AUTHOR_*` / `GIT_COMMITTER_*` set from step 2, so `%ct` (graph slot) and authorship are preserved.
5. `git stash store -m <subject> <new-oid>` — the relabelled entry now exists.
6. Drop the old entry by oid (`drop_stash_by_oid`).

Failure before 5 writes nothing visible (an unreachable commit at most). Failure at 6 leaves both entries — duplicate, never loss — and the error says so.

*Why rewrite the commit:* GitLane reads `%s`; `git stash store -m` alone only changes `%gs`, so the old label would still show (and a duplicate entry appears). *Alternative:* switch the list to `%gs` and only re-store. Rejected — `%gs` differs from today's labels for every existing stash, and it still needs store+drop.

### Rename ordering
Store-then-drop makes the renamed stash `stash@{0}`. Keeping its index would mean dropping and re-storing every newer entry — a multi-step rewrite of the whole stack with a real loss window. GitLane addresses stashes by oid (GL-117), so apply/pop/branch stay correct; the navigator just lists it first, and its graph position does not move.

### IPC four layers (one new command)
| Layer | `stash_rename` |
| --- | --- |
| impl | `git::write::stash_rename::stash_rename` |
| command + handler | async `stash_rename(path, oid, message)` in `commands/commits.rs` wrapping `blocking`; add to `generate_handler!` in `lib.rs` |
| types | returns `String`; no new serde type |
| TS api | `api.stashRename(path, oid, message)` in `src/lib/api/git/commits.ts` |

Remote-capable: add `commits::stash_rename(path, oid, message)` to `agent/dispatch.rs`. Registration tests in `commands/registration_tests/` must pass.

### Store
- `repoWriteActions/stashes.ts`: add `renameStash(oid, message)` via `runOp` (same as `dropStash`); extend `RepoState`.
- `useUi`: add `renamingStashOid` + `startStashRename(oid)` / `endStashRename()` next to the existing menu state. No new store.

## Risks / Trade-offs

- [Naming at creation is two writes (stash, then rename)] → acceptable; both are fast local ops and the stash exists safely before the rename starts.
- [Rename reorders the stack] → documented in spec; oid addressing keeps every operation correct.
- [Duplicate entry if drop fails after store] → acceptable over loss; the error names it so the user can drop one.
- [Signing prompts on `commit-tree`] → pass `--no-gpg-sign`; `git stash` never signs its commits, so the rewritten one matches. `commit-tree` runs no hooks.
- [Row restructure touches keyboard nav in the graph] → keep `historyKeyboardNav` behaviour; existing `StashRows.test.tsx` and keyboard-nav tests guard it.
- [Hover-only controls are invisible on touch/keyboard] → pencil also shows on focus-within, and Rename… is in the context menu.

## Migration Plan

None — additive; existing stashes and list format are untouched. Rollback is reverting the change.
