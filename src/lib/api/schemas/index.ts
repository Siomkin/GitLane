// Runtime schemas for every IPC response (GL-57). The `lib/api` wrappers parse
// each `invoke()` result through one of these (`validate.ts`'s `parse`) so a
// serde-struct/schema drift surfaces as a clear IpcValidationError at the
// seam instead of an undefined-access crash inside a component.
//
// The schema is the single source of truth for a wire shape: it validates at
// runtime, carries the field docs, and the public type (under `git/types/`,
// `github/types.ts`, `providers.ts`, `terminal.ts`, `updater.ts`,
// `externalEditors.ts`) is its `z.infer`. Add a field here and to the Rust
// struct; the type follows.
//
// Response objects use Zod's default `.strip()` (no `.strict()`) deliberately.
// A newer backend that adds a field must not throw on an older frontend —
// forward-compat is preferred over fail-fast here. Request schemas in
// `requests.ts` are the opposite: `.strict()` so a misspelled optional
// expectation fails immediately instead of silently dropping a guard.
//
// One module per domain, mirroring `git/types/` (plus `github`, `providers`,
// `terminal`, `updater` for the flat wrapper modules). `git/types/auth.ts` has
// no schema module: its shapes (`GitTransportAuthRef`, `RemoteAccountRef`) are
// request arguments, never responses. Event payload schemas live in `events.ts`.

export * from "./conflicts";
export * from "./diff";
export * from "./differences";
export * from "./externalEditors";
export * from "./files";
export * from "./github";
export * from "./graph";
export * from "./mergeHistory";
export * from "./preview";
export * from "./providers";
export * from "./refs";
export * from "./repo";
export * from "./requests";
export * from "./status";
export * from "./terminal";
export * from "./updater";
export * from "./worktree";
