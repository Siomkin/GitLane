// The modal family: every pending request that renders as an in-app dialog,
// plus the run latches the worktree flows keep across a dismissal.
//
// One slice because they share a reset (`resetDialogs`) and a rule — opening any
// of them closes the menu that raised it.

import type {
  AiActionsRequest,
  ConfirmRequest,
  DeleteBranchRequest,
  DeleteWorktreeRequest,
  EditCommitMessageRequest,
  GithubSigninRequest,
  HandoffRequest,
  OpenRemoteRequest,
  PromptRequest,
  ProviderOauthSigninRequest,
  RemoveDetachedRequest,
  SquashRequest,
  WorktreeConflictDialogRequest,
} from "./dialogTypes";
import type { MenuSlice } from "./menus";
import type { SliceSet } from "./slice";

export type {
  AiActionsRequest,
  ConfirmRequest,
  DeleteBranchRequest,
  DeleteWorktreeRequest,
  EditCommitMessageRequest,
  GithubSigninRequest,
  HandoffRequest,
  OpenRemoteRequest,
  PromptOption,
  PromptRequest,
  ProviderOauthSigninRequest,
  RemoveDetachedRequest,
  SquashRequest,
  WorktreeConflictDialogRequest,
} from "./dialogTypes";

export interface DialogsSlice {
  /** AI actions popup (short/full description, implementation comment, …).
   *  `commits` is newest-first; `working` folds in the uncommitted WIP row. */
  aiActions: AiActionsRequest | null;
  /** Pending destructive-action confirmation modal (null = none open). */
  confirm: ConfirmRequest | null;
  /** Pending text-input modal (null = none open). */
  prompt: PromptRequest | null;
  /** Counts opened prompts, so one that follows another starts fresh. */
  promptId: number;
  /** Pending local-HEAD commit-message editor (null = none open). */
  editCommitMessage: EditCommitMessageRequest | null;
  /** Pending in-app GitHub sign-in modal (GL-106), null = none open. Carries the
   * initial host; the dialog owns host choice and run/progress state. */
  githubSignin: GithubSigninRequest | null;
  openRemote: OpenRemoteRequest | null;
  openOpenRemote: (req: OpenRemoteRequest) => void;
  closeOpenRemote: () => void;
  /** Pending native provider OAuth sign-in modal (GL-139), null = none open. */
  providerOauthSignin: ProviderOauthSigninRequest | null;
  /** Pending worktree branch hand-off modal (null = none open). */
  handoff: HandoffRequest | null;
  /** True while a hand-off move is in flight. The success path routes through
   * `loadRepo(destination)`, whose repo-switch cleanup must NOT close the
   * dialog then (it's about to show the result); any other repo switch does. */
  handoffRunning: boolean;
  /** Pending delete-branch-and-worktree modal (GL-107), null = none open. */
  deleteWorktree: DeleteWorktreeRequest | null;
  /** True while a delete-branch-and-worktree op is in flight. A store-level latch
   * (the dialog's own `inFlight` ref dies when it closes mid-run), so a reopened
   * dialog can't start a second delete racing the first on shared git state. */
  deleteWorktreeRunning: boolean;
  /** Pending delete-branch modal, null = none open. */
  deleteBranch: DeleteBranchRequest | null;
  /** True while a branch delete started from that modal is in flight (a closed
   * dialog's run keeps going), so a reopened one can't start a second. */
  deleteBranchRunning: boolean;
  /** Pending bulk remove-detached-worktrees modal, null = none open. */
  removeDetached: RemoveDetachedRequest | null;
  /** True while the remove-detached sweep is in flight — a store-level latch so a
   * reopened dialog can't start a second sweep racing the first. */
  removeDetachedRunning: boolean;
  /** Pending squash modal, null = none open. */
  squash: SquashRequest | null;
  /** True while a squash started from that modal is in flight (a closed
   * dialog's squash keeps going), so a reopened one can't start a second. */
  squashRunning: boolean;
  /** Pending cross-worktree rebase conflict prompt, null = none open. */
  worktreeConflictDialog: WorktreeConflictDialogRequest | null;
  /** The What's new update dialog, opened from the titlebar update indicator.
   *  Not repo-bound, so a repo switch leaves it open. */
  whatsNewOpen: boolean;

  openAiActions: (scope: AiActionsRequest) => void;
  closeAiActions: () => void;
  /** Open the destructive-action confirmation modal. */
  requestConfirm: (req: ConfirmRequest) => void;
  closeConfirm: () => void;
  /** Open the text-input modal. */
  requestPrompt: (req: PromptRequest) => void;
  closePrompt: () => void;
  /** Open the local-HEAD commit-message editor. */
  requestEditCommitMessage: (req: EditCommitMessageRequest) => void;
  closeEditCommitMessage: () => void;
  /** Open the in-app GitHub sign-in modal for `host` (GL-106). */
  openGithubSignin: (host: string) => void;
  closeGithubSignin: () => void;
  /** Open the native provider OAuth sign-in modal (GL-139). */
  openProviderOauthSignin: (req: ProviderOauthSigninRequest) => void;
  closeProviderOauthSignin: () => void;
  /** Open the worktree hand-off modal. */
  openHandoff: (req: HandoffRequest) => void;
  closeHandoff: () => void;
  /** Flag a hand-off move as in flight (set by the dialog's run hook). */
  setHandoffRunning: (running: boolean) => void;
  /** Open the delete-branch-and-worktree modal (GL-107). */
  openDeleteWorktree: (req: DeleteWorktreeRequest) => void;
  closeDeleteWorktree: () => void;
  /** Flag a delete-branch-and-worktree op as in flight (set by the dialog's run hook). */
  setDeleteWorktreeRunning: (running: boolean) => void;
  /** Open the delete-branch modal. */
  openDeleteBranch: (req: DeleteBranchRequest) => void;
  closeDeleteBranch: () => void;
  setDeleteBranchRunning: (running: boolean) => void;
  /** Open the bulk remove-detached-worktrees modal. */
  openRemoveDetached: (req: RemoveDetachedRequest) => void;
  closeRemoveDetached: () => void;
  /** Flag the remove-detached sweep as in flight (set by the dialog's run hook). */
  setRemoveDetachedRunning: (running: boolean) => void;
  /** Open the squash-commits modal. */
  openSquash: (req: SquashRequest) => void;
  closeSquash: () => void;
  /** Flag a squash op as in flight (set by the dialog's run hook). */
  setSquashRunning: (running: boolean) => void;
  openWorktreeConflictDialog: (req: WorktreeConflictDialogRequest) => void;
  closeWorktreeConflictDialog: () => void;
  openWhatsNew: () => void;
  closeWhatsNew: () => void;
}

/** The modal family. A hand-off intentionally switches to its destination while
 * running and keeps its result dialog — every other repo-bound worktree flow is
 * stale. `dropRunningHandoff` overrides that for the paths where the hand-off's
 * own worktree is the thing that went away. */
export const resetDialogs = (
  s: Pick<DialogsSlice, "handoff" | "handoffRunning">,
  dropRunningHandoff = false,
) =>
  ({
    confirm: null,
    prompt: null,
    editCommitMessage: null,
    handoff: s.handoffRunning && !dropRunningHandoff ? s.handoff : null,
    deleteWorktree: null,
    deleteBranch: null,
    removeDetached: null,
    squash: null,
    worktreeConflictDialog: null,
    aiActions: null,
  }) satisfies Partial<DialogsSlice>;

/** Any modal in this family owns the keyboard — confirm / prompt / edit-commit,
 *  AI actions, worktree flows, and the GitHub / provider OAuth sign-in slots
 *  (those live here, not a fake accounts slice). */
export const overlayOpenDialogs = (s: DialogsSlice) =>
  s.confirm !== null ||
  s.prompt !== null ||
  s.editCommitMessage !== null ||
  s.githubSignin !== null ||
  s.openRemote !== null ||
  s.providerOauthSignin !== null ||
  s.handoff !== null ||
  s.deleteWorktree !== null ||
  s.deleteBranch !== null ||
  s.removeDetached !== null ||
  s.squash !== null ||
  s.worktreeConflictDialog !== null ||
  s.aiActions !== null ||
  s.whatsNewOpen;

export function createDialogsSlice(
  set: SliceSet<DialogsSlice & Pick<MenuSlice, "menu">>,
): DialogsSlice {
  return {
    aiActions: null,
    confirm: null,
    prompt: null,
    promptId: 0,
    editCommitMessage: null,
    githubSignin: null,
    openRemote: null,
    providerOauthSignin: null,
    handoff: null,
    handoffRunning: false,
    deleteWorktree: null,
    deleteWorktreeRunning: false,
    deleteBranch: null,
    deleteBranchRunning: false,
    removeDetached: null,
    removeDetachedRunning: false,
    squash: null,
    squashRunning: false,
    worktreeConflictDialog: null,
    whatsNewOpen: false,

    openAiActions: (scope) => set({ menu: null, aiActions: scope }),
    closeAiActions: () => set({ aiActions: null }),

    requestConfirm: (req) => set({ menu: null, confirm: req }),
    closeConfirm: () => set({ confirm: null }),

    requestPrompt: (req) => set((s) => ({ menu: null, prompt: req, promptId: s.promptId + 1 })),
    closePrompt: () => set({ prompt: null }),

    requestEditCommitMessage: (req) => set({ menu: null, editCommitMessage: req }),
    closeEditCommitMessage: () => set({ editCommitMessage: null }),

    openGithubSignin: (host) => set({ menu: null, githubSignin: { host } }),

    openOpenRemote: (req) => set({ menu: null, openRemote: req }),
    closeOpenRemote: () => set((s) => (s.openRemote === null ? s : { openRemote: null })),
    openWhatsNew: () => set({ menu: null, whatsNewOpen: true }),
    closeWhatsNew: () => set({ whatsNewOpen: false }),
    closeGithubSignin: () => set((s) => (s.githubSignin === null ? s : { githubSignin: null })),

    openProviderOauthSignin: (req) => set({ menu: null, providerOauthSignin: req }),
    closeProviderOauthSignin: () =>
      set((s) => (s.providerOauthSignin === null ? s : { providerOauthSignin: null })),

    openHandoff: (req) => set({ menu: null, handoff: req }),
    // Deliberately does NOT clear `handoffRunning`: a dismissed dialog leaves the
    // move running, and the flag must hold until it settles so loadRepo's overlay
    // cleanup can tell the hand-off's own destination switch from a genuine one.
    closeHandoff: () => set((s) => (s.handoff === null ? s : { handoff: null })),
    setHandoffRunning: (running) =>
      set((s) => (s.handoffRunning === running ? s : { handoffRunning: running })),

    openDeleteWorktree: (req) => set({ menu: null, deleteWorktree: req }),
    // Deliberately does NOT clear `deleteWorktreeRunning`: a dismissed dialog leaves
    // the delete running, and the flag must hold until it settles so a reopened
    // dialog can't start a second, racing delete (mirrors handoff, GL-107).
    closeDeleteWorktree: () =>
      set((s) => (s.deleteWorktree === null ? s : { deleteWorktree: null })),
    setDeleteWorktreeRunning: (running) =>
      set((s) => (s.deleteWorktreeRunning === running ? s : { deleteWorktreeRunning: running })),
    openDeleteBranch: (req) => set({ menu: null, deleteBranch: req }),
    // Leaves `deleteBranchRunning` alone: a closed dialog's delete still runs.
    closeDeleteBranch: () => set((s) => (s.deleteBranch === null ? s : { deleteBranch: null })),
    setDeleteBranchRunning: (running) =>
      set((s) => (s.deleteBranchRunning === running ? s : { deleteBranchRunning: running })),

    openRemoveDetached: (req) => set({ menu: null, removeDetached: req }),
    // Like the other worktree flows, dismissing mid-run leaves the sweep running
    // (failures toast; all-ok is silent); `removeDetachedRunning` must hold until it
    // settles so a reopened dialog can't start a second, racing sweep.
    closeRemoveDetached: () =>
      set((s) => (s.removeDetached === null ? s : { removeDetached: null })),
    setRemoveDetachedRunning: (running) =>
      set((s) => (s.removeDetachedRunning === running ? s : { removeDetachedRunning: running })),
    openSquash: (req) => set({ menu: null, squash: req }),
    // Leaves `squashRunning` alone: a closed dialog's squash keeps running.
    closeSquash: () => set((s) => (s.squash === null ? s : { squash: null })),
    setSquashRunning: (running) =>
      set((s) => (s.squashRunning === running ? s : { squashRunning: running })),
    openWorktreeConflictDialog: (req) => set({ menu: null, worktreeConflictDialog: req }),
    closeWorktreeConflictDialog: () =>
      set((s) => (s.worktreeConflictDialog === null ? s : { worktreeConflictDialog: null })),
  };
}
