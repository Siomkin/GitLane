# Design: Deterministic Conflict Auto-Resolve

## Engine Choice

A pure TypeScript module. No libgit2 read, git CLI write, or forge call is added.

`conflict_file` already returns the marker text and index stages, and `mergeFileOf` (`three-way/mergeBlocks.ts`) already cuts them into conflicts with `ours`, `theirs` and `base`. Rust has no conflict-marker parser, so a backend engine would need a second one whose region numbering matched the frontend's exactly. Staying in the frontend also works with an older remote agent; without index stages it just offers fewer results.

No IPC layer, remote classification, or dependency changes.

## Rules

New `src/features/conflicts/auto-resolve/autoRules.ts`, a pure function from the loaded file content to `{ regionIdx, rule, decision }[]`. Checked in this order for each well-formed conflict:

1. `same`: Yours and Theirs match in layout → `ours`. Needs no base.
2. `reformat`: Yours matches the ancestor in layout → `theirs`, or Theirs matches it → `ours`.

Both results are a whole side, so they are ordinary `whole` choices and staging needs no new code path.

### Matching layout

Two line lists match when they have the same number of lines and each pair matches after CR, indentation and trailing whitespace are removed. A line that starts inside a block comment keeps its indentation, which can carry meaning there. Spacing inside a line is compared exactly, except where all of these hold:

- the file is `.ts`, `.mts`, `.cts`, `.rs`, `.json` or `.jsonc`. JSX text gives spaces meaning, and `.js` files can hold JSX, so `.tsx`, `.jsx`, `.js`, `.mjs` and `.cjs` get indentation matching only;
- the gap is outside strings and comments, next to one of `, ; ( ) [ ] { }`;
- the line has no `/` outside strings and comments, since it may start a regular expression.

### When a file is not eligible

Whitespace inside a literal is content, and a conflict can start inside a literal opened far above it. The scanner therefore reads each full side of the file line by line, tracking block comments across lines. The whole file gets no results when any line, in the base as well:

- ends inside a string or template literal, or has an unmatched quote;
- contains a Rust raw-string opener (`r"`, `r#"`, and the `b`/`c` forms);
- has a slash that may or may not open a regular expression, when a quote or comment opener follows it;
- has an odd number of backticks in a file that can hold JSX, where `//` in text can hide a template;

or when a block comment is still open at the end of the file. This also rejects some harmless files, such as JSX text with an apostrophe. A missed convenience is acceptable; a wrong merge is not.

Rust lifetimes (`'a`) are not quotes: in Rust, `'` opens a literal only when it closes as a single character or escape.

File types come from the extension. `highlight()` is not reused: it drops no text, but it tolerates unclosed strings, which is the case that must be detected here.

### What a conflict is compared with

Git moves lines that both sides share out of a conflict, so the text between its markers can make an added line look like a reformatted one. `reformat` therefore compares everything between the nearest *anchors*: context lines that both sides kept from the same ancestor line.

- Lines are matched by layout key, not by text. Matched by text, a re-indented line can pair with a different line that already had that indentation.
- Each line is followed from git's text to the side's index stage and from there to the ancestor.
- Between the anchors, git's text for each side must match that side's stage. If it does not, git merged one side's change into the same lines and the rule does not apply.
- Conflicts with no anchor between them are judged together.
- An empty ancestor range never matches: text was added there, not reformatted.

This needs all three index stages. Ancestor lines in diff3 markers are not used, because zdiff3 markers look the same but have shared lines removed from the sides only. Add/add conflicts have no ancestor, so only `same` can apply.

A file with nested or leftover markers, as a criss-cross merge writes in diff3 style, gets no results.

## State

No new store. The `whole` variant of `HunkChoice` gains `auto?: "same" | "reformat"`. Keeping it on the choice means that:

- any manual decision replaces the entry and clears the label;
- the existing hunk fingerprint drops the choice when the hunk changes on disk. The fingerprint leaves the ancestor out, so `autoStands` also rechecks the rule when content is re-read and before staging;
- staging and reset clear it with the other choices.

`useDecisionEditing` gains two actions:

- `autoResolve(path)` computes results from the content cached at click time and fills only empty entries (`??=`, as `takeAll` does). It does nothing when the file has a whole-file rewrite.
- `undoAuto(path)` removes only entries that still carry `auto`.

Neither calls `applyPending`: pending non-conflicting changes keep their own action and still hold back staging.

## UI

- `ConflictEditorHeader` tools: an "Auto-resolve (n)" button beside "Apply non-conflicting", and "Undo auto-resolved (n)" while any remain. Each is hidden at zero.
- `ResultPane` note at the end of the conflict's first line: "took Theirs · Yours only reformatted", with the conflict number in its tooltip. The existing Undo button applies. Conflicts have no title row, so their lines stay level in all three columns. An open conflict has one color in all three columns, joined by ribbons, with the changed words marked in the original lines too, and a Both button.
- Side by side and Inline show these conflicts as decided, through the shared choices. They get no new controls.

The Doop frame "Conflict Workspace — Deterministic Auto-Resolve" is a draft of an earlier idea. It shows stacked cards, an `apart` rule and an Inspect button that this change does not have. This document wins where they differ.

## Size

`useConflictResolver.ts` is at 367 lines and only passes the two actions through. If it nears the 400-line ceiling, split it at a real seam first.
