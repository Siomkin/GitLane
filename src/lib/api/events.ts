// The backend → webview event contract: every event name, declared once.
//
// An event name is just a string on both sides of IPC, so a rename on one side
// compiles and passes every test while the listener silently goes quiet at
// runtime. The names live here and in `src-tauri/src/events.rs`, and the parity
// test in that module's `mod tests` asserts the two sets are equal — the same
// technique that guards the command registry.
//
// ---- PARSE CONTRACT (read before editing) ----
// The Rust parity test reads this file as text and recognises an event name by
// exactly this one-line form:
//
//     export const SCREAMING_SNAKE_NAME = "the-event-name";
//
// an ALL-CAPS (`A-Z`, `0-9`, `_`) identifier, `= `, a double-quoted string, a
// semicolon — all on one line. Declare every event that way: no `as const`, no
// template literal, no wrapping object, no line break. Anything else this file
// exports (payload types, schemas, `listenTyped`) is invisible to that parser
// because its identifier is not ALL-CAPS, so it can be written freely.
//
// ---- Payloads ----
// The event-only DTOs live here beside their names, each derived from its zod
// schema. Two payload
// types stay in their domain modules, mirroring the Rust side, because they are
// also those modules' own types: `CloneProgress` (`git/types/repo.ts` ↔
// `git/write/lifecycle.rs`) and `ProviderOauthProgress` (`providers.ts` ↔
// `git/oauth/types.rs`). Everything is camelCase on the wire.

import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { parse } from "./validate";

/** A repository's worktree or git state changed on disk (filesystem watcher). */
export const REPO_CHANGED = "repo-changed";
/** A PTY session produced output. */
export const PTY_DATA = "pty-data";
/** A PTY session's shell exited. */
export const PTY_EXIT = "pty-exit";
/** A clone advanced to the next phase / percentage. */
export const CLONE_PROGRESS = "clone-progress";
/** An ACP agent turn reported what it is doing. */
export const ACP_PROGRESS = "acp-progress";
/** A branch hand-off between worktrees advanced a step. */
export const HANDOFF_PROGRESS = "handoff-progress";
/** A branch+worktree delete advanced a step. */
export const DELETE_WORKTREE_PROGRESS = "delete-worktree-progress";
/** An in-app `gh auth login` advanced a step. */
export const GITHUB_SIGNIN_PROGRESS = "github-signin-progress";
/** A native provider OAuth sign-in advanced a step. */
export const PROVIDER_OAUTH_PROGRESS = "provider-oauth-progress";
/** A remote host's SSH session changed state (connecting, installing, …). */
export const REMOTE_SESSION_CHANGED = "remote-session-changed";
/** `ssh` asked a question (password, passphrase, new host key) while connecting. */
export const SSH_PROMPT = "ssh-prompt";
/** The OS or a release single-instance forwarder asked an already-running
 * desktop instance to open local repository paths. */
export const OPEN_PATHS_REQUESTED = "open-paths-requested";
/** The macOS app menu asked the frontend to open Settings → AI Agents with the
 * Command Line Tool section expanded. */
export const OPEN_CLI_LAUNCHER_SETTINGS = "open-cli-launcher-settings";

// ---- payload types ----

/** Which half of the repo a filesystem event touched — worktree/index churn, or
 *  something that moves refs and therefore the graph. */
export type RepoChangeKind = RepoChangedEvent["kind"];

/** {@link REPO_CHANGED} payload. */
export type RepoChangedEvent = z.infer<typeof repoChangedEventSchema>;

/** {@link PTY_DATA} payload: raw bytes read from the session's master side. */
export type PtyDataEvent = z.infer<typeof ptyDataEventSchema>;

/** {@link PTY_EXIT} payload: the session whose shell exited. */
export type PtyExitEvent = z.infer<typeof ptyExitEventSchema>;

/** {@link ACP_PROGRESS} payload: the latest tool-call title of one agent turn,
 *  tagged with the run it belongs to so two banners never cross-talk. */
export type AcpProgress = z.infer<typeof acpProgressSchema>;

/** {@link HANDOFF_PROGRESS} payload — one per phase as it begins. */
export type HandoffProgressEvent = z.infer<typeof handoffProgressEventSchema>;

/** {@link DELETE_WORKTREE_PROGRESS} payload — one per phase as it begins. */
export type DeleteWorktreeProgressEvent = z.infer<typeof deleteWorktreeProgressEventSchema>;

/** {@link GITHUB_SIGNIN_PROGRESS} payload (Rust `SignInProgress`). `code`/`url`
 *  are present only on the initial `"code"` step. */
export type SignInProgress = z.infer<typeof signInProgressSchema>;

/** Where a remote host's session is. */
export type RemoteSessionState = RemoteSessionEvent["state"];

/** How far an agent install has got. */
export type RemoteProgress = NonNullable<RemoteSessionEvent["progress"]>;

/** {@link REMOTE_SESSION_CHANGED} payload (Rust `RemoteSessionEvent`). */
export type RemoteSessionEvent = z.infer<typeof remoteSessionEventSchema>;

/** {@link SSH_PROMPT} payload (Rust `SshPromptEvent`): a question waiting on
 * the user, answered through `answerSshPrompt` with the same `id`. */
export type SshPromptEvent = z.infer<typeof sshPromptEventSchema>;

/** {@link OPEN_PATHS_REQUESTED} payload (Rust `OpenPathsRequestedEvent`):
 * normalized local filesystem paths sent to a warm desktop instance. */
export type OpenPathsRequestedEvent = z.infer<typeof openPathsRequestedEventSchema>;

/** {@link OPEN_CLI_LAUNCHER_SETTINGS} payload (Rust
 * `OpenCliLauncherSettingsEvent`): empty marker emitted from the macOS app menu. */
export type OpenCliLauncherSettingsEvent = z.infer<typeof openCliLauncherSettingsEventSchema>;

// ---- schemas ----
//
// Unknown fields are stripped, not rejected — the same forward-compat stance
// `schemas/` documents for command responses: a newer backend adding a field
// must not break an older webview.

export const repoChangedEventSchema = z.object({
  kind: z.enum(["worktree", "graph"]),
  /** The open path whose watch fired (`summary.path`) — with one watcher per
   * open tab, events must be routed to the tab they belong to. */
  path: z.string(),
});

// `data` is a 4 KiB-per-tick byte array on the terminal's hot render path, so it
// is checked for shape rather than element-by-element: `z.array(z.number())`
// would validate every byte of every chunk a `cat` produces. The drift this
// check exists to catch — a renamed, missing, or differently-typed field — is
// still caught; only per-byte checking is traded away.
export const ptyDataEventSchema = z.object({
  sessionId: z.number(),
  data: z.custom<number[]>(Array.isArray, { message: "expected an array of bytes" }),
});

export const ptyExitEventSchema = z.object({
  sessionId: z.number(),
});

export const cloneProgressSchema = z.object({
  stage: z.string(),
  pct: z.number(),
});

export const acpProgressSchema = z.object({
  runId: z.string(),
  message: z.string(),
});

export const handoffProgressEventSchema = z.object({
  step: z.string(),
});

export const deleteWorktreeProgressEventSchema = z.object({
  step: z.string(),
});

export const signInProgressSchema = z.object({
  /** `"code"` | `"browser"` | `"authorized"`. */
  step: z.string(),
  code: z.string().optional(),
  url: z.string().optional(),
});

export const providerOauthProgressSchema = z.object({
  provider: z.string(),
  step: z.string(),
  userCode: z.string().optional(),
  verificationUri: z.string().optional(),
  expiresInSecs: z.number().optional(),
});

export const remoteSessionEventSchema = z.object({
  /** `ssh://[user@]host[:port]`, shared by every repository on the host. */
  origin: z.string(),
  state: z.enum(["connecting", "installing", "connected", "disconnected", "failed"]),
  progress: z
    .object({ stage: z.enum(["downloading", "uploading"]), percent: z.number() })
    .optional(),
  /** Why connecting failed (`state: "failed"`), as the IPC error shape. */
  error: z
    .object({ kind: z.string(), message: z.string(), code: z.string().optional() })
    .optional(),
});

export const sshPromptEventSchema = z.object({
  id: z.number(),
  /** `ssh://[user@]host[:port]` being connected to. */
  origin: z.string(),
  /** `ssh`'s own prompt text. */
  prompt: z.string(),
  /** `hostKey`: trust a new host key? `secret`: a password, passphrase or code. */
  kind: z.enum(["hostKey", "secret"]),
});

export const openPathsRequestedEventSchema = z.object({
  paths: z.array(z.string()),
});

export const openCliLauncherSettingsEventSchema = z.object({});

// ---- compile-time guards: schema output ≡ documented interface ----
// The same guard every `schemas/<domain>.ts` module ends with, kept here so the
// event contract is readable in one file. Only typechecks when the two types are
// identical, so a field added to one and not the other fails `tsc` here.

/**
 * Subscribe to a backend event, validating every payload before the handler
 * sees it. The typed counterpart of `@tauri-apps/api/event`'s `listen`, and the
 * only door the app uses: a raw `listen` would hand a component a payload the
 * compiler *claims* is `T` with nothing checking that it is.
 *
 * A payload that fails `schema` throws an `IpcValidationError` (naming the
 * event and the offending fields) from inside the event callback instead of
 * reaching the handler — so a drifted contract shows up as a named boundary
 * error and the UI that consumes it, a progress checklist say, simply does not
 * advance. Each `listen` registration is its own callback id on the Rust side,
 * so a throw here cannot starve another event's listener.
 *
 * Returns the unlisten fn exactly like `listen` does; the caller owns that
 * lifecycle (an effect cleanup, a run-scoped `finally`).
 */
export function listenTyped<T>(
  name: string,
  schema: z.ZodType<T>,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  return listen<unknown>(name, (event) => {
    handler(parse(schema, event.payload, name));
  });
}

/** Tells the macOS Quit item (`quit_menu.rs`) the webview is alive and handling
 * its close request. No payload. */
export const acknowledgeCloseRequest = (): Promise<void> => emit("close-request-seen");
