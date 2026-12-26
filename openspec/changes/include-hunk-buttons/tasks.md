# Tasks

## 1. Implementation

- [x] 1.1 Work out what a hunk's buttons act on, in `includeDiffModel`.
- [x] 1.2 Let the diff views take per-hunk header buttons, and let discard be disabled with a reason.
- [x] 1.3 Wire them up in `IncludeReview`, and add the string in all seven locales.

## 2. Checks

- [x] 2.1 Test staging the rest, unstaging, discarding after confirmation, and the disabled discard.
- [x] 2.2 Run `bun run build`, lint, sizes, cycles and coverage.
- [x] 2.3 Stage, unstage and discard a hunk in the running app, in light and dark themes.
