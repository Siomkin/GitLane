# Design

## Context

See proposal.md for motivation. Current layout:

- Interfaces live in `src/lib/api/git/types/*.ts`, `src/lib/api/github/types.ts` and the flat wrapper modules. Consumers import them from `@/lib/api`.
- Schemas live in `src/lib/api/schemas/*.ts`, except those in `events.ts`, `remote.ts` and `cliLauncher.ts`, which sit beside their interface.
- The type modules also hold things that are not wire shapes: constants, helpers such as `headStateOf`, and request types without a schema.
- `docs/tauri-plugin-decisions.md` (GL-57) chose the interface as the type source of truth so that field comments would survive. This change reverses that part and keeps the comments by moving them.

There is no engine, store, Rust or graph work.

## Goals / Non-Goals

**Goals:** one definition per validated payload; identical resulting types; no consumer edits.

**Non-Goals:** reorganizing `src/lib/api`, or tightening schemas along the way.

## Decisions

### 1. Aliases stay in the type modules

`types/repo.ts` keeps exporting `RepoSummary`, now as `export type RepoSummary = z.infer<typeof repoSummarySchema>`. The schema is imported with `import type`, so there is no runtime import cycle even though `schemas/repo.ts` imports the `ForgeKind` constant from the same module. Schemas that are private today are exported when an alias needs them.

*Alternative:* move the aliases next to the schemas and delete the type modules. Rejected: it churns imports for no gain, and those modules still own constants and helpers.

### 2. Comments move onto the schema

Field comments go on the schema's fields and the type's comment goes on the alias. Comments that explain a wire contract, such as why a rename must stage both paths, must move word for word. They are the reason GL-57 kept the interfaces.

### 3. The existing guards prove the change, then go

For each domain the order is: replace the interface with an alias, run `bun check`, then delete that domain's guards. While a guard compares a schema with its own alias it proves nothing, so the real evidence is that the guard passed immediately before the swap and that every consumer still type-checks after it.

### 4. Three shapes need care

- **`PrStateRaw`** (`"OPEN" | … | (string & {})`) cannot be expressed as a plain zod enum. It stays hand-written and `z.custom<PrStateRaw>` keeps using it.
- **Defaults and `.catch`** (`WorkingChanges`, `SshConnection`, conflicts, pull requests) must use the output type. `z.infer` is the output type, so fields stay required after parsing.
- **`emptyAdvancedState`** is typed `AdvancedRepoState` and is also the default inside `workingChangesSchema`. The alias comes from the inner schema only, so there is no circular inference.

### 5. Constants feed the enum

Where a constant object and a `z.enum` list the same values, the enum is built with `Object.values(Constant)`.

## Risks / Trade-offs

- [One mistaken schema edit now changes the type too, where the guard used to flag it] → consumers still type-check against it, and a mismatch with Rust still fails at the seam with a named error. This is the accepted cost of a single definition.
- [Editor hovers show an expanded object instead of an interface name] → accepted; names, go-to-definition and field comments remain.
- [Comments get lost in the move] → review each domain's diff for comments that were removed and not re-added.
- [Slower type checking] → time `bun check` before and after, and record both.

## Migration Plan

One domain at a time, each leaving `bun check` green. Any domain can be reverted alone, because aliases and interfaces are interchangeable to consumers.
