import { BranchKind, type BranchInfo } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { validateBranchName } from "@/lib/refName";
import type { RepoState } from "@/store/repo/types";
import type { PromptRequest } from "@/store/ui";

export type PromptFn = (req: PromptRequest) => void;
export type RunFn = (op: () => Promise<string>) => void;

interface CreateWorktreePromptOptions {
  /** The reference is a commit/tag, so the new worktree has no branch. */
  detached?: boolean;
  /** A branch is already checked out elsewhere, forcing this worktree to use
   * its captured tip without checking out the branch itself. */
  detachedAt?: string;
}

/** A sibling directory path for a new worktree: `/work/repo` + `feat/x` →
 * `/work/repo-wt-feat-x`. Pre-fills the create-worktree prompt. */
function defaultWorktreePath(base: string, ref: string): string {
  const trimmed = base.replace(/\/+$/, "");
  const safe = ref.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${trimmed}-wt-${safe || "detached"}`;
}

/** Prompt for a path, then create + open a worktree checked out to `reference`.
 * The copy names whether it opens on a branch or without one; "linked" is an
 * implementation detail shared by both states, not a user-facing alternative. */
export function promptCreateWorktree(
  requestPrompt: PromptFn,
  run: RunFn,
  createWorktreeAt: (path: string, ref: string) => Promise<string>,
  reference: string,
  workdir: string,
  label: string,
  options: CreateWorktreePromptOptions = {},
) {
  const { detached, detachedAt } = options;
  requestPrompt({
    title: i18n.t("navigation:menus.prompts.createWorktreeTitle", { label }),
    message: detachedAt
      ? i18n.t("navigation:menus.prompts.createWorktreeDetachedAtMessage", { label, detachedAt })
      : detached
        ? i18n.t("navigation:menus.prompts.createWorktreeDetachedMessage")
        : i18n.t("navigation:menus.prompts.createWorktreeBranchMessage", { label }),
    placeholder: i18n.t("navigation:menus.prompts.createWorktreePlaceholder"),
    defaultValue: defaultWorktreePath(workdir, label),
    confirmLabel: i18n.t("navigation:menus.prompts.createWorktreeConfirm"),
    onSubmit: (path) => run(() => createWorktreeAt(path, reference)),
  });
}

/** Prompt for a new branch name, then create a worktree that checks out a fresh
 * branch of that name starting at `reference` (`git worktree add -b`). The
 * worktree path is derived from the branch name; the branch name is validated
 * with the same `check-ref-format` rules as Create/Rename branch. */
export function promptNewBranchWorktree(
  requestPrompt: PromptFn,
  run: RunFn,
  createWorktreeAt: (path: string, ref: string, newBranch?: string) => Promise<string>,
  reference: string,
  workdir: string,
  label: string,
) {
  requestPrompt({
    title: i18n.t("navigation:menus.prompts.newBranchWorktreeTitle", { label }),
    message: i18n.t("navigation:menus.prompts.newBranchWorktreeMessage"),
    placeholder: i18n.t("navigation:menus.prompts.newBranchWorktreePlaceholder"),
    confirmLabel: i18n.t("navigation:menus.prompts.newBranchWorktreeConfirm"),
    validate: validateBranchName,
    onSubmit: (name) =>
      run(() => createWorktreeAt(defaultWorktreePath(workdir, name), reference, name)),
  });
}

/** Branch-picker prompt for "Compare <head> with…": offers the repo's other
 * branches (current first, then locals, then remotes) as a searchable list so
 * the user selects the comparison base instead of typing it. The selected
 * branch becomes the diff base. */
export function promptCompareBranch(
  requestPrompt: PromptFn,
  openCompare: RepoState["openCompare"],
  branches: BranchInfo[],
  head: string,
  cur: string | null,
) {
  const others = branches.filter((x) => x.name !== head);
  const locals = others
    .filter((x) => x.kind === BranchKind.Local)
    .sort((x, y) => (x.name === cur ? -1 : y.name === cur ? 1 : x.name.localeCompare(y.name)));
  const remotes = others.filter((x) => x.kind === BranchKind.Remote).sort((x, y) => x.name.localeCompare(y.name));
  const options = [
    ...locals.map((x) => ({
      value: x.name,
      hint: x.name === cur ? i18n.t("navigation:menus.prompts.compareBranchCurrentHint") : undefined,
    })),
    ...remotes.map((x) => ({ value: x.name, hint: i18n.t("navigation:menus.prompts.compareBranchRemoteHint") })),
  ];
  requestPrompt({
    title: i18n.t("navigation:menus.prompts.compareBranchTitle", { head }),
    message: i18n.t("navigation:menus.prompts.compareBranchMessage"),
    placeholder: i18n.t("navigation:menus.prompts.compareBranchPlaceholder"),
    defaultValue: cur && cur !== head ? cur : "",
    confirmLabel: i18n.t("navigation:menus.prompts.compareBranchConfirm"),
    options,
    onSubmit: (other) => {
      const base = other.trim();
      if (!base) return;
      void openCompare({
        base,
        head,
        baseLabel: base,
        headLabel: head,
        scope: "branch",
        title: i18n.t("navigation:menus.prompts.comparingTitle", { head, base }),
      });
    },
  });
}

/** Two-step prompt (name → message) for an annotated tag at `sha`. */
export function promptAnnotatedTag(
  requestPrompt: PromptFn,
  run: RunFn,
  createAnnotatedTagAt: (name: string, message: string, sha?: string) => Promise<string>,
  sha: string | undefined,
  label: string,
) {
  requestPrompt({
    title: i18n.t("navigation:menus.prompts.annotatedTagTitle", { label }),
    placeholder: i18n.t("navigation:menus.prompts.annotatedTagPlaceholder"),
    confirmLabel: i18n.t("navigation:menus.prompts.annotatedTagNext"),
    onSubmit: (name) =>
      requestPrompt({
        title: i18n.t("navigation:menus.prompts.annotatedTagMessageTitle", { name }),
        placeholder: i18n.t("navigation:menus.prompts.annotatedTagMessagePlaceholder"),
        defaultValue: name,
        confirmLabel: i18n.t("navigation:menus.prompts.annotatedTagConfirm"),
        onSubmit: (message) => run(() => createAnnotatedTagAt(name, message, sha)),
      }),
  });
}
