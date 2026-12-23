# Proposal: Derive frontend API types from the zod schemas

## Why

Every payload that crosses IPC is described twice in TypeScript: once as a hand-written interface and once as a zod schema, with about 140 `assertEqual` guards whose only job is to prove the two are the same. Adding one field means editing both, plus the Rust struct. Since the guards already prove the types identical, the interface can be derived from the schema and the second copy deleted.

## What Changes

- Types that have a schema become `z.infer<typeof …Schema>` aliases under the same names and in the same modules, so no consumer import changes.
- Field and type comments move from the interfaces onto the schemas.
- Constants shared with a schema (`RefKind`, `CLI_LAUNCHER_STATE`) feed `z.enum` directly, as `ForgeKind` already does, instead of repeating their values.
- All `assertEqual` guards and `src/lib/api/schemas/assertEqual.ts` are deleted.
- The rule documents and the recorded GL-57 decision are updated: the schema becomes the source of truth for both the runtime shape and the type.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. `skip_specs: true` is set because this is a pure refactor. The `ipc/commands` requirement "Every command response is validated at the API seam" keeps holding with the same schemas, and no runtime behavior changes.

## Non-goals

- Changing any schema's behavior: strictness, defaults, `.catch` fallbacks and optional fields stay exactly as they are.
- Generating TypeScript from Rust (`ts-rs`, `specta`). It stays deferred, as recorded in `docs/tauri-plugin-decisions.md`.
- Adding schemas for types that have none, such as `GitTransportAuthRef`, `RepoSigningConfig`, `HistorySearchQuery`, `PrCreateInput` and the command error payload. They stay hand-written.
- Replacing the hand-written fast validator for the commit graph.
- Moving or renaming public types, or changing how consumers import them.
- New dependencies.

## Impact

- **GitHub issue:** none.
- **Process touched:** frontend types only. No Rust behavior, command, payload or capability change. One Rust doc comment (`src-tauri/src/git/types.rs`) is reworded.
- **Secrets/auth:** none. No credential field is added, and the auth reference types are untouched.
- **IPC risk:** low. The wire format and validation are unchanged. A field in Rust that disagrees with the schema still fails at runtime, as today.
- **Code:** `src/lib/api/` (types, schemas, `events.ts`, `remote.ts`, `cliLauncher.ts`, `providers.ts`, `terminal.ts`, `updater.ts`, `externalEditors.ts`), `docs/rules/architecture-rules.md`, `docs/tauri-plugin-decisions.md`.
- **Pattern to copy:** `forgeKindSchema` in `src/lib/api/schemas/repo.ts`, which builds its enum from the exported constant.
