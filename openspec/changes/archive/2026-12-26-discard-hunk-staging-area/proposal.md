# Proposal

## Why

Issue #875 asks for staging and discard that work like Fork's. The Include view can discard one
difference, but the Staging area, which is the default view, only offers "Stage hunk". Discarding part
of a file there means switching views.

## What Changes

- Each unstaged hunk in the Staging area gets a labelled "Discard hunk" button beside "Stage hunk".
  It asks for confirmation, then restores the hunk to its index content in the working tree.
- Unlike the Include view's discard, it also works when the hunk touches a staged change: the lines go
  back to the staged version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `changes/patch-staging`: adds discarding one unstaged hunk.

## Impact

- Rust and IPC: one new remote-capable command, `discard_hunk`, modelled on `apply_hunk`.
- Frontend: hunk header button, confirmation, one store action, strings in all seven locales.
- It destroys working-tree edits, so it is confirmed and refused when the hunk no longer matches what
  was shown. No secret or auth surface.

## Non-goals

- Discard on file rows, folders, single lines or renamed files.
- Any change to the Include view's discard, including its refusal beside staged changes.
