# Proposal: Pre-Merge Conflict Preview

- **GitHub Issue:** none
- **Processes touched:** Rust backend, IPC (including `gitlane-agent` remote dispatch), React frontend
- **Capabilities:**
  - Modified: `openspec/specs/history/write-ops/spec.md`
  - Modified: `openspec/specs/pull-requests/detail/spec.md`

## Why

GitLane already previews destructive impact before running reset, branch delete, discard, and force-push, yet merging one branch into another still discovers conflicts only after `git merge` mutates the working tree and index. Previewing whether a merge is clean or which files and conflict regions would collide lets users decide upfront without leaving a dirty merge state behind.

## What Changes

- Add a read-only merge dry-run check backed by `git merge-tree --write-tree --name-only -z <ours> <theirs>` (Git ≥ 2.38, gracefully degrading to unavailable on older Git versions) that never modifies the working tree, index, or `HEAD`.
- Return the conflicting paths and per-file conflict-region counts (`<<<<<<< ` marker count from the ephemeral merged tree blob; `0` for binary or modify/delete conflicts), cached in memory by `(repo_path, ours_oid, theirs_oid)`.
- Show a live conflict-preview pill (`Clean merge · 0 conflicts` or `<N> files · <M> conflicts`) and expandable conflicting-file list inside the drag-and-drop branch `ActionMenu` (copying the preview pattern in `src/components/chrome/overlays/menus/action-menu/`).
- Show a base-drift conflict-preview indicator in the PR detail header when the PR's base branch has new commits ahead of the PR head, with an expandable conflicting-file list and a direct "Merge & resolve" action.

## Non-goals

- Do not preview rebase conflict chains commit-by-commit in this change.
- Do not resolve conflicts automatically or alter the working tree during preview.
- Do not add a new Rust crate or Tauri plugin; use existing `git` CLI runner helpers and a small bounded in-memory LRU cache (`VecDeque`/`HashMap` under `Mutex`).

## Secrets, Auth & IPC Risk

- No credentials, tokens, or network calls are involved; `git merge-tree` runs with every transport refused, so it uses only objects already present locally.
- Remote-capable: classify `preview_merge_conflicts` in `src-tauri/src/agent/dispatch.rs` so SSH-hosted repositories preview conflicts on the host without transferring blobs.
- Existing pattern to mirror: `src-tauri/src/git/write/preview` / `src-tauri/src/git/types/preview.rs` and `src/components/chrome/overlays/menus/action-menu/DropActionRow.tsx`.
