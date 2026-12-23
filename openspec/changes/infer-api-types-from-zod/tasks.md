# Tasks

## 1. Pilot on one domain

- [x] 1.1 Record the time of `bun check` and the line count of `src/lib/api` in this file; verify both are written down
- [x] 1.2 Convert `src/lib/api/git/types/status.ts` to aliases of `schemas/status.ts`, moving comments onto the schema and exporting the schemas it needs, then delete that module's `assertEqual` calls; verify `bun check`, `bun run cycles` and the working-changes tests pass
- [x] 1.3 Update the header of `src/lib/api/schemas/index.ts` and the `parse` comment in `validate.ts` to say the schema is the source of truth for shape and type; verify neither still describes a compile-time guard

## 2. Git domains

- [x] 2.1 Convert `repo` and `worktree`, leaving `HeadState`, `RepoOpenError`, `RepoSigningConfig`, `ForgeKind` and the helpers hand-written; verify `bun check` and `types/repo.test.ts` pass
- [x] 2.2 Convert `refs` and `graph`, building the ref-kind enum from `RefKind` and leaving `HistorySearchQuery` and the fast graph validator as they are; verify `validate.test.ts` passes, including the lockstep test
- [x] 2.3 Convert `diff`, `differences`, `files` and `preview`; verify `bun check` and the `differences` tests pass
- [x] 2.4 Convert `conflicts` and `mergeHistory`; verify the defaulted `base`, `ours` and `theirs` fields are still non-optional and their tests pass
- [x] 2.5 Convert `requests` and `CapturedIdentity`, keeping every request schema `.strict()`; verify `capturedIdentity.test.ts` and `commits.test.ts` pass

## 3. Other domains

- [x] 3.1 Convert `github/types.ts`, keeping `PrStateRaw`, `GithubAccountRef`, `PrCreateInput` and other types without a schema hand-written; verify the pull request tests pass and unknown states still pass through unchanged
- [x] 3.2 Convert the schema-backed types in `providers.ts`, `terminal.ts`, `updater.ts` and `externalEditors.ts`; verify their tests pass
- [x] 3.3 Convert the types beside their schemas in `events.ts`, `remote.ts` and `cliLauncher.ts`, building the launcher state enum from `CLI_LAUNCHER_STATE`; verify `events.test.ts` and `remote.test.ts` pass, and `cargo test events` still finds matching event names

## 4. Remove the guard and update the rules

- [x] 4.1 Delete `src/lib/api/schemas/assertEqual.ts` and its entry in `scripts/coverage-baseline.json`; verify a search of `src/`, `docs/rules/` and `scripts/` finds no `assertEqual`
- [x] 4.2 Update `docs/rules/architecture-rules.md` (layer 4 and the lockstep rule) to say a new field is added to the Rust struct and the zod schema, with the type derived; verify it no longer asks for a matching interface
- [x] 4.3 Update the GL-57 section of `docs/tauri-plugin-decisions.md` with the reversed decision and its reason, leaving the codegen deferral in place, and reword the comment at the top of `src-tauri/src/git/types.rs`; verify all three documents agree

## 5. Integration checks

- [x] 5.1 Review the full diff for deleted comments that were not moved, and for any schema whose validation changed; verify there are none
- [x] 5.2 Run `bun check`, `bun run lint`, `bun run cycles`, `bun run sizes`, `bun run build`, and `bun run test:coverage && bun run coverage`; verify all pass
- [x] 5.3 Run `cargo fmt --all -- --check` and `cargo test registration_tests` in `src-tauri`; verify both pass
- [x] 5.4 Repeat the measurements from 1.1 and record the difference here; verify `bun check` is not noticeably slower

## Measurements

| | Before | After |
| --- | --- | --- |
| Lines in `src/lib/api` (tests included) | 8,020 | 7,076 |
| `bun check` (warm, three runs) | 0.57–1.12 s | 0.61–0.64 s |
