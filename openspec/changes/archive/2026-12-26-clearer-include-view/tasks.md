# Tasks

## 1. UI

- [x] 1.1 `TriStateCheckbox`: permanent unticked outline, solid staged box, tinted mixed box.
- [x] 1.2 `WorkingInspector`: staging hint under the view switch, in the Include view only.
- [x] 1.3 `IncludeReview`: trash icon in place of "»".
- [x] 1.4 File rows: 42px high, no gap between rows, less space under the Staging-area headings.
- [x] 1.5 `working_changes`: counts against HEAD for partly staged files, shown in the Include list.

## 2. Wording

- [x] 2.1 Update the Include strings and add the hint in all seven locales.
- [x] 2.2 Match the wording of the Rust partly-staged refusal.
- [x] 2.3 Update the README's Include paragraph.

## 3. Tests and checks

- [x] 3.1 Cover the three checkbox states, the hint, and the gutter's stage and discard controls.
- [x] 3.2 Run `bun run build`, lint, sizes, cycles, coverage, and the Rust fmt, clippy and tests.
- [x] 3.3 Check the Include view in the running app, in light and dark themes.
