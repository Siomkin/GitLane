# Proposal: Deterministic Conflict Auto-Resolve

- **GitHub Issue:** none
- **Processes touched:** Rust backend, IPC (including `gitlane-agent` remote dispatch), React frontend
- **Capabilities:**
  - Modified: `openspec/specs/conflicts/resolution/spec.md`

## Why

In GitLane's `ConflictWorkspace`, users currently jump directly from manual per-hunk picking to invoking an AI coding agent (`AiConflictResolve`). Many real-world merge and rebase conflicts are purely mechanical — identical changes formatted differently, one side reformatting while the other changed logic, or disjoint edits to separate tokens on the same line — and can be resolved instantaneously, offline, and with zero LLM ambiguity.

## What Changes

- Add a pure-Rust deterministic conflict-proposal engine applying three strict zero-ambiguity rules to each `(base, ours, theirs)` conflict region, naming the exact rule that matched:
  - `same` — `ours` and `theirs` produce identical non-layout token streams (ignoring whitespace and trailing commas before closing brackets; preserving leading indentation in indentation-sensitive languages such as Python).
  - `reformat` — one side matches `base` semantically after stripping layout tokens, so the other side's substantive change wins.
  - `apart` — `ours` and `theirs` keep the same line count as `base` and edit disjoint tokens separated by at least one untouched token on the same line, combined via 3-way token merge.
- Expose an IPC command that inspects a conflicted text file (or all unresolved text files) and returns per-hunk deterministic proposals without writing anything to the working tree or index.
- Add an "Auto-resolve trivial" action button in `ConflictWorkspace` beside `Resolve remaining with AI`, displaying rule badges (`rule: same`, `rule: reformat`, `rule: apart`) on auto-resolved hunks with per-hunk `Inspect` and `Undo`, plus `Undo all auto`.
- Leave any semantically ambiguous hunk untouched for manual or AI resolution.

## Non-goals

- Do not guess intent or apply heuristic/fuzzy merges when both sides change overlapping tokens or alter line counts.
- Do not auto-stage or write resolved files to disk before the user explicitly stages them.
- Do not bundle Tree-sitter grammars for this feature; token splitting uses a lightweight lexical scanner with language-aware indentation preservation.

## Secrets, Auth & IPC Risk

- Pure local computation over conflicted file text; no credentials, tokens, or network requests.
- Remote-capable: register in `src-tauri/src/agent/dispatch.rs` so remote SSH repositories compute proposals on the host.
- Existing pattern to mirror: `src-tauri/src/git/conflicts.rs`, `src-tauri/src/commands/conflicts.rs`, and `src/features/conflicts/conflict-workspace/`.
