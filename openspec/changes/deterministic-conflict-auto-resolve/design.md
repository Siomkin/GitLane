# Design: Deterministic Conflict Auto-Resolve

## Engine Choice

- **Pure-Rust backend computation (libgit2 stage reads + pure lexical/3-way token diff):** Read the 3-way conflict stages (`base`, `ours`, `theirs`) from the index / conflicted regions using existing `src-tauri/src/git/conflicts/` helpers, then run a pure-Rust rule engine (`same` → `reformat` → `apart`) inside `blocking(move || …)`.
- **Crate decision (`docs/tauri-plugin-decisions.md`):** Evaluate adding `imara-diff` (Apache-2.0, zero unsafe, minimal pure-Rust histogram diff crate) for the 3-way token merge in `apart`, or reuse a small internal LCS 3-way token merger if avoiding a new dependency. Record any crate addition in `docs/tauri-plugin-decisions.md`. Zero Tauri plugins, JS packages, capabilities, or CSP changes.
- **String-literal safety:** The lexical tokenizer keeps quoted strings (`"..."`, `'...'`, `` `...` ``) intact as single tokens so whitespace changes inside string literals are never misclassified as layout reformatting.
- **Indentation sensitivity:** Detect `.py`, `.pyi`, `.yaml`, `.yml`, `.nim`, `.coffee`, `.haml`, `.pug`, `.sass` by extension and retain leading indentation on line-initial tokens when comparing semantic token streams.

## Four-Layer IPC Contract + Remote Classification

1. **Impl:** `src-tauri/src/git/conflicts/auto_resolve.rs` (pure rule engine + tokenizer + 3-way token merger) called from `src-tauri/src/git/conflicts.rs::propose_trivial_conflict_resolutions(path, file_path)`.
2. **Command + registration:** `propose_trivial_conflict_resolutions` (`async fn`, `#[cfg_attr(feature = "desktop", tauri::command)]`) in `src-tauri/src/commands/conflicts.rs` + registered in `src-tauri/src/lib.rs`.
3. **Types:** `TrivialResolutionRule` (`Same | Reformat | Apart`, camelCase) and `TrivialConflictProposal` (`regionIndex: usize`, `rule: TrivialResolutionRule`, `resolvedText: String`) in `src-tauri/src/git/types/conflicts.rs`.
4. **TS API + schema:** Zod schemas in `src/lib/api/schemas/conflicts.ts`, types in `src/lib/api/git/types/conflicts.ts`, and `proposeTrivialConflictResolutions` in `src/lib/api/git/conflicts.ts`.
5. **Remote classification:** Add `propose_trivial_conflict_resolutions` to `src-tauri/src/agent/dispatch.rs`.

## Frontend Architecture & Stores

- **No new Zustand store:** Extend the existing local conflict resolver state in `src/features/conflicts/conflict-workspace/` so each hunk decision optionally records `autoRule?: "same" | "reformat" | "apart"`.
- **Components:** Add a focused `TrivialAutoResolveBar.tsx` and rule badge rendering inside `ConflictEditor` / hunk headers, keeping `ConflictWorkspace.tsx` under the 400-line ceiling.
- **Interaction with AI resolve:** Clicking "Auto-resolve trivial" populates matching hunks first; "Resolve remaining with AI" skips already-decided hunks automatically.
