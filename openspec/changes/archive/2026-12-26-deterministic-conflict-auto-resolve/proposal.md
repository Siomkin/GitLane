# Proposal: Deterministic Conflict Auto-Resolve

- **GitHub Issue:** none
- **Processes touched:** React frontend only. No Rust, IPC, or `gitlane-agent` change.
- **Capabilities:**
  - Modified: `openspec/specs/conflicts/resolution/spec.md` (added requirements only)

## Why

In the conflict workspace the user either decides every conflict by hand or asks an AI agent. Some conflicts need neither: both sides made the same edit with different indentation, or one side only re-indented lines the other side really changed. GitLane can settle those instantly and offline, provided it never treats a meaningful difference as formatting.

## What Changes

- Add an "Auto-resolve" action to the three-way toolbar of the open file. It shows how many undecided conflicts qualify and is hidden when none do.
- Two rules, each of which always takes one whole side:
  - `same`: Yours and Theirs differ only in layout, so Yours is taken.
  - `reformat`: one side differs from the common ancestor only in layout, so the other side is taken.
- "Layout" is deliberately narrow: indentation and trailing whitespace, plus spacing next to brackets, commas and semicolons in files that cannot contain JSX. Line breaks, trailing commas, comments and string contents always count as meaningful.
- Only TypeScript/JavaScript, Rust and JSON files qualify. In every other file type the action does not appear.
- An auto-resolved conflict names its rule in the note on its first line in Result and uses the existing per-conflict Undo. One more action undoes all auto-resolved conflicts in the file.

## Non-goals

- No combining of edits from both sides, even when they touch separate parts of one line. `slice(1, n)` and `slice(0, n - 1)` merge cleanly as text and can still be wrong together. That needs its own change with an explicit review step.
- No matching across different line breaks, such as a call wrapped by a formatter. A line break can change meaning (`return` followed by a value).
- No resolving across several files at once.
- No change to AI resolve. Starting a run still clears the file's decisions, auto-resolved ones included, and still sends every conflict in the file.
- No new dependency, command, store, or setting.

## Secrets, Auth & IPC Risk

- None. Local computation over text the conflict editor has already loaded. Nothing is written or staged until the user stages the file.
- Existing pattern to mirror: "Apply non-conflicting" and `takeAll` in `src/features/conflicts/`.
