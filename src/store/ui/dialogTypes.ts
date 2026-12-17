// Request payload types for the modal family (`src/store/ui/dialogs.ts`).

import type { AiActionScope } from "@/lib/aiActionScope";
import type { ForgeAuthProvider, WorktreeInfo } from "@/lib/api";
import type { ResolvableText } from "@/lib/i18n";
import type { PromptOption } from "@/lib/ui";
import type { HandoffRequest } from "@/lib/worktreeHandoff";
import type { SquashTarget } from "@/store/squashTargets";

// Declared in `lib` (the store never imports a feature, and `lib` never imports
// the store); re-exported so dialog consumers keep one import site.
export type { HandoffRequest, PromptOption };

/** The open-remote dialog (remote-ssh-repos): it validates and connects, then
 *  hands the `ssh://` locator to whoever raised it to open as a tab. */
export interface OpenRemoteRequest {
  onOpen: (locator: string) => void;
}

/** Which changes the AI actions popup runs over, plus the command to start on.
 *  The scope shape itself is owned by the pure `lib/aiActionScope` module. */
export type AiActionsRequest = AiActionScope & {
  /** Preselected command — review-all / Describe pass `"short"`; menus omit it
   *  and the popup starts on implementation comment. */
  action?: string;
};

/** A pending confirmation prompt for a destructive action (drop stash, delete
 * branch, hard reset, …). Rendered as an in-app modal — native `window.confirm`
 * is unreliable in the Tauri webview, so we never use it. */
export interface ConfirmRequest {
  title: ResolvableText;
  /** Optional second line with detail / the irreversible consequence. */
  message?: ResolvableText;
  /** Glyph in the tone tile beside the title (default "alert"). */
  icon?: "alert" | "trash" | "stash" | "branch" | "worktree";
  /** Labelled subjects of the action, shown above the details: a `ref` value
   * renders as a branch chip, `worktree`/`commit` as their matching RefChip,
   * and `path` in monospace. Keeps long ref names out of the title and button,
   * which have no room to wrap them. */
  facts?: {
    label: ResolvableText;
    value: string;
    kind?: "ref" | "worktree" | "commit" | "path" | "text";
  }[];
  /** Concrete impact lines shown before the action runs. */
  details?: ResolvableText[];
  /** High-risk consequences or recovery limitations. */
  warnings?: ResolvableText[];
  /** Confirm-button label (default "Confirm"). */
  confirmLabel?: ResolvableText;
  /** Style the confirm button as destructive (red). */
  danger?: boolean;
  /** Run when the user confirms. */
  onConfirm: () => void;
  /** Optional alternative action rendered between Cancel and the confirm
   * button (e.g. blocked checkout: "Check out here" vs "Open that worktree").
   * Choosing it closes the dialog like a confirm. */
  secondary?: { label: ResolvableText; onClick: () => void };
}

/** A pending text-input prompt (rename branch, tag name, …).
 * Rendered as an in-app modal — native `window.prompt` is unreliable in the
 * Tauri webview. */
export interface PromptRequest {
  title: string;
  /** Optional helper line under the title. */
  message?: string;
  /** Input placeholder. */
  placeholder?: string;
  /** Pre-filled value (e.g. the current branch name when renaming). With
   * `options`, this pre-highlights the matching row instead of pre-filling the
   * search box. */
  defaultValue?: string;
  /** Use a multiline editor for full commit messages or longer text. */
  multiline?: boolean;
  /** Submit-button label (default "OK"). */
  confirmLabel?: string;
  /** When set, the field becomes a searchable picker over these options (like
   * the branch navigator) rather than a bare text input — so the user selects
   * instead of typing the exact ref. The typed text filters the list; a typed
   * value not in the list is still accepted on submit. */
  options?: PromptOption[];
  /** Optional synchronous validator for the trimmed value. Returns an error
   * message to block submission (shown inline, submit disabled) or `null` when
   * valid. Not used with `options`. */
  validate?: (value: string) => string | null;
  /** Run with the trimmed value; only fired when the input is non-empty. */
  onSubmit: (value: string) => void;
}

/** The selected local HEAD commit message being reworded. The dedicated
 * dialog owns its local Message / Conventional draft; only the initial value
 * and the final submit callback cross the store. */
export interface EditCommitMessageRequest {
  /** Optional helper line under the fixed "Edit commit message" title. */
  message?: string;
  /** The commit's current full message. */
  defaultValue: string;
  /** Run with the trimmed full message after the user confirms. */
  onSubmit: (value: string) => void;
}

/** A pending in-app GitHub sign-in (GL-106), rendered by GithubSigninDialog. Only
 * the initial host crosses the store; the dialog owns host choice, the device
 * code, and run/progress state (transient, per-open). */
export interface GithubSigninRequest {
  /** Host to sign in to, e.g. "github.com" or a GHES hostname. */
  host: string;
}

/** A pending native provider OAuth sign-in modal (GL-139). Only the provider +
 * host (and an optional remote to bind on success) cross the store; the dialog
 * owns the device code / authorize URL and run/progress state. */
export interface ProviderOauthSigninRequest {
  provider: ForgeAuthProvider;
  /** Credential host to sign in to, e.g. "gitlab.com" or "bitbucket.org". */
  host: string;
  /** When set, the remote whose URL username is pinned to the OAuth transport
   * username on success (so it immediately authenticates via `providerToken`). */
  remote?: string;
}

/** A pending combined delete of a branch and its linked worktree (GL-107),
 * rendered by DeleteWorktreeDialog: destructive preview/confirm → live step
 * checklist → success/failure. Only the subject crosses the store; the dialog
 * owns the impact preview and run/progress state (transient, per-open). */
export interface DeleteWorktreeRequest {
  /** The branch being deleted. */
  branch: string;
  /** Absolute path of the linked worktree removed before the branch is deleted. */
  worktreePath: string;
}

/** A pending delete of one local branch, optionally with its same-named remote
 * counterpart, rendered by DeleteBranchDialog: preview/confirm → step checklist
 * → outcome. `repoPath` pins the repository the menu was opened on. */
export interface DeleteBranchRequest {
  branch: string;
  repoPath: string;
  /** The live upstream offered as "also delete on the remote"; `oid` is the
   * remote-tracking tip used as the lease. Null when there is none to offer. */
  alsoRemote: { remote: string; branch: string; oid: string } | null;
}

/** A pending bulk removal of the detached worktrees, rendered by
 * RemoveDetachedDialog: destructive preview/confirm → live per-worktree
 * checklist → summary. The sweep loop is frontend-driven (one removal per
 * target), so each target is its own checklist row that ticks (or fails) as the
 * loop reaches it. The full target list crosses the store — captured at open so
 * a mid-run worktree refresh can't rewrite the checklist. */
export interface RemoveDetachedRequest {
  /** The detached worktrees to remove, already filtered to the removable set
   * (never the main worktree or the one backing the open tab). */
  targets: WorktreeInfo[];
}

/** A pending squash of a contiguous commit selection, rendered by SquashDialog:
 * edit commit message → live step checklist (squash → refresh graph) → done /
 * error. Closing mid-run is safe: the squash keeps running in the background. */
export interface SquashRequest {
  /** Selected commits (newest-first, ordered by graph row). */
  shas: string[];
  /** Combined commit message seeded oldest-first from the selected commits. */
  defaultMessage: string;
  /** True when the range ends at HEAD (tip squash runs commit hooks). */
  atTip: boolean;
  /** Pinned sibling branch target when squashing on a non-checked-out branch. */
  target?: SquashTarget;
}

/** A rebase executed in another (non-active) worktree paused on merge conflicts.
 * Offers to open that worktree in place, open it in a new tab, or stay here. */
export interface WorktreeConflictDialogRequest {
  path: string;
  name: string;
}
