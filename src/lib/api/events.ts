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
// The event-only DTOs live here beside their names, with a zod schema each and
// an `assertEqual` guard holding schema and interface together. Two payload
// types stay in their domain modules, mirroring the Rust side, because they are
// also those modules' own types: `CloneProgress` (`git/types/repo.ts` ↔
// `git/write/lifecycle.rs`) and `ProviderOauthProgress` (`providers.ts` ↔
// `git/oauth/types.rs`). Everything is camelCase on the wire.

import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { cliLauncherStatusSchema, type CliLauncherStatus } from "./cliLauncher";
import type { CloneProgress } from "./git";
import type { ProviderOauthProgress } from "./providers";
import { assertEqual } from "./schemas/assertEqual";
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
/** The macOS app menu installed or updated the `gitlane` CLI launcher. */
export const CLI_LAUNCHER_CHANGED = "cli-launcher-changed";

// ---- payload types ----

/** Which half of the repo a filesystem event touched — worktree/index churn, or
 *  something that moves refs and therefore the graph. */
export type RepoChangeKind = "worktree" | "graph";

/** {@link REPO_CHANGED} payload. */
export interface RepoChangedEvent {
  kind: RepoChangeKind;
  /** The open path whose watch fired (`summary.path`) — with one watcher per
   * open tab, events must be routed to the tab they belong to. */
  path: string;
}

/** {@link PTY_DATA} payload: raw bytes read from the session's master side. */
export interface PtyDataEvent {
  sessionId: number;
  data: number[];
}

/** {@link PTY_EXIT} payload: the session whose shell exited. */
export interface PtyExitEvent {
  sessionId: number;
}

/** {@link ACP_PROGRESS} payload: the latest tool-call title of one agent turn,
 *  tagged with the run it belongs to so two banners never cross-talk. */
export interface AcpProgress {
  runId: string;
  message: string;
}

/** {@link HANDOFF_PROGRESS} payload — one per phase as it begins. */
export interface HandoffProgressEvent {
  step: string;
}

/** {@link DELETE_WORKTREE_PROGRESS} payload — one per phase as it begins. */
export interface DeleteWorktreeProgressEvent {
  step: string;
}

/** {@link GITHUB_SIGNIN_PROGRESS} payload (Rust `SignInProgress`). `code`/`url`
 *  are present only on the initial `"code"` step. */
export interface SignInProgress {
  /** `"code"` | `"browser"` | `"authorized"`. */
  step: string;
  code?: string;
  url?: string;
}

/** Where a remote host's session is. */
export type RemoteSessionState = "connecting" | "installing" | "connected" | "disconnected" | "failed";

/** How far an agent install has got. */
export interface RemoteProgress {
  stage: "downloading" | "uploading";
  percent: number;
}

/** {@link REMOTE_SESSION_CHANGED} payload (Rust `RemoteSessionEvent`). */
export interface RemoteSessionEvent {
  /** `ssh://[user@]host[:port]`, shared by every repository on the host. */
  origin: string;
  state: RemoteSessionState;
  progress?: RemoteProgress;
  /** Why connecting failed (`state: "failed"`), as the IPC error shape. */
  error?: { kind: string; message: string; code?: string };
}

/** {@link SSH_PROMPT} payload (Rust `SshPromptEvent`): a question waiting on
 * the user, answered through `answerSshPrompt` with the same `id`. */
export interface SshPromptEvent {
  id: number;
  /** `ssh://[user@]host[:port]` being connected to. */
  origin: string;
  /** `ssh`'s own prompt text. */
  prompt: string;
  /** `hostKey`: trust a new host key? `secret`: a password, passphrase or code. */
  kind: "hostKey" | "secret";
}

/** {@link OPEN_PATHS_REQUESTED} payload (Rust `OpenPathsRequestedEvent`):
 * normalized local filesystem paths sent to a warm desktop instance. */
export interface OpenPathsRequestedEvent {
  paths: string[];
}

/** {@link CLI_LAUNCHER_CHANGED} payload (Rust `CliLauncherChangedEvent`):
 * refreshed launcher status emitted after an out-of-band menu install. */
export interface CliLauncherChangedEvent {
  status: CliLauncherStatus;
  ok: boolean;
}

// ---- schemas ----
//
// Unknown fields are stripped, not rejected — the same forward-compat stance
// `schemas/` documents for command responses: a newer backend adding a field
// must not break an older webview.

export const repoChangedEventSchema = z.object({
  kind: z.enum(["worktree", "graph"]),
  path: z.string(),
});

// `data` is a 4 KiB-per-tick byte array on the terminal's hot render path, so it
// is checked for shape rather than element-by-element: `z.array(z.number())`
// would validate every byte of every chunk a `cat` produces. The drift this
// guard exists to catch — a renamed, missing, or differently-typed field — is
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
  origin: z.string(),
  state: z.enum(["connecting", "installing", "connected", "disconnected", "failed"]),
  progress: z
    .object({ stage: z.enum(["downloading", "uploading"]), percent: z.number() })
    .optional(),
  error: z
    .object({ kind: z.string(), message: z.string(), code: z.string().optional() })
    .optional(),
});

export const sshPromptEventSchema = z.object({
  id: z.number(),
  origin: z.string(),
  prompt: z.string(),
  kind: z.enum(["hostKey", "secret"]),
});

export const openPathsRequestedEventSchema = z.object({
  paths: z.array(z.string()),
});

export const cliLauncherChangedEventSchema = z.object({
  status: cliLauncherStatusSchema,
  ok: z.boolean(),
});

// ---- compile-time guards: schema output ≡ documented interface ----
// The same guard every `schemas/<domain>.ts` module ends with, kept here so the
// event contract is readable in one file. Only typechecks when the two types are
// identical, so a field added to one and not the other fails `tsc` here.

assertEqual<z.infer<typeof repoChangedEventSchema>, RepoChangedEvent>(true);
assertEqual<z.infer<typeof ptyDataEventSchema>, PtyDataEvent>(true);
assertEqual<z.infer<typeof ptyExitEventSchema>, PtyExitEvent>(true);
assertEqual<z.infer<typeof cloneProgressSchema>, CloneProgress>(true);
assertEqual<z.infer<typeof acpProgressSchema>, AcpProgress>(true);
assertEqual<z.infer<typeof handoffProgressEventSchema>, HandoffProgressEvent>(true);
assertEqual<z.infer<typeof deleteWorktreeProgressEventSchema>, DeleteWorktreeProgressEvent>(true);
assertEqual<z.infer<typeof signInProgressSchema>, SignInProgress>(true);
assertEqual<z.infer<typeof providerOauthProgressSchema>, ProviderOauthProgress>(true);
assertEqual<z.infer<typeof remoteSessionEventSchema>, RemoteSessionEvent>(true);
assertEqual<z.infer<typeof sshPromptEventSchema>, SshPromptEvent>(true);
assertEqual<z.infer<typeof openPathsRequestedEventSchema>, OpenPathsRequestedEvent>(true);
assertEqual<z.infer<typeof cliLauncherChangedEventSchema>, CliLauncherChangedEvent>(true);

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
