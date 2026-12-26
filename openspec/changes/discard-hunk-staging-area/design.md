# Design

## Context

`apply_hunk` already finds the displayed hunk in a fresh `git diff` and refuses a changed header or body
(`extract_single_hunk_patch`). `revert_line_range` already restores lines, but refuses next to staged
content, because an Include difference is measured against HEAD.

## Decisions

### D1. A new command instead of a flag on `revert_line_range`

An unstaged hunk is measured against the index, so restoring it to the index is always well defined and
never touches staged content. A separate `discard_hunk` keeps the Include guard intact. It reuses
`extract_single_hunk_patch` and runs `git apply --reverse` on the working tree only (git CLI write).

The four IPC layers: `git/write/patch_staging/apply.rs`, `commands/staging.rs` + `generate_handler!` +
`agent/dispatch.rs`, no new types, `lib/api/git/staging.ts`.

### D2. Refuse a new-file patch

Reversing the hunk of an intent-to-add file deletes the file. The backend refuses it and the button is
not offered; discarding the whole file covers that case.

### D3. One "Unavailable" pill

Discard is unavailable exactly when "Stage hunk" is, so the existing pill explains both.

## Risks / Trade-offs

- [Lost edits] → confirmation, plus the header and body check against the displayed hunk.
