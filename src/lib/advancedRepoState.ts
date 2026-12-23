import type { AdvancedRepoState, FileChange, WorkingChanges } from "./api";
import { i18n } from "./i18n/instance";

export const emptyAdvancedState: AdvancedRepoState = {
  submodules: [],
  lfs: { detected: false, installed: null, issues: [] },
  sparseCheckout: { enabled: false, patterns: [], truncated: false },
};

export const advancedState = (changes: WorkingChanges): AdvancedRepoState =>
  changes.advanced ?? emptyAdvancedState;

export const advancedNotices = (changes: WorkingChanges): string[] => {
  const advanced = advancedState(changes);
  const notices: string[] = [];

  if (advanced.submodules.length > 0) {
    const dirty = advanced.submodules.filter((submodule) => submodule.dirty || !submodule.initialized);
    notices.push(
      dirty.length > 0
        ? i18n.t("common:advancedRepo.submodulesDirty", { count: dirty.length })
        : i18n.t("common:advancedRepo.submodulesConfigured", { count: advanced.submodules.length }),
    );
  }
  if (advanced.lfs.issues.length > 0) {
    notices.push(advanced.lfs.issues[0]);
  }
  if (advanced.sparseCheckout.enabled) {
    notices.push(i18n.t("common:advancedRepo.sparseEnabled"));
    if (advanced.sparseCheckout.truncated) {
      // The pattern list was capped (see fileWriteGuard): GitLane can't verify
      // every path against it, so its outside-checkout warnings become
      // best-effort. Say so, and reassure that git itself still enforces the
      // sparse rules when the change is actually staged/committed.
      notices.push(i18n.t("common:advancedRepo.sparseTruncated"));
    }
  }

  return notices;
};

export const advancedFileGuard = (file: FileChange | undefined): string | null => {
  if (!file?.advanced) return null;
  if (file.advanced.kind === "submodule") {
    return i18n.t("common:advancedRepo.submoduleGuard", { message: file.advanced.message });
  }
  if (file.advanced.kind === "sparse") {
    return i18n.t("common:advancedRepo.sparseGuard", { message: file.advanced.message });
  }
  return file.advanced.message;
};

export const fileWriteGuard = (
  file: FileChange | undefined,
  changes: WorkingChanges,
): string | null => {
  const explicit = advancedFileGuard(file);
  if (explicit || !file) return explicit;

  // libgit2 can omit visible-but-outside-sparse paths from status, so the UI
  // also checks sparse patterns before offering write actions for visible rows.
  // Skip this when the backend truncated the pattern list: a non-match is then
  // inconclusive (a later, unsent pattern may include the path), and the
  // authoritative skip-worktree annotation above already blocks tracked
  // outside-sparse files. Blocking here on a partial list would falsely reject
  // valid stage/commit for files included by a pattern we never received.
  const sparse = advancedState(changes).sparseCheckout;
  if (
    sparse.enabled &&
    !sparse.truncated &&
    !pathIsInSparseCheckout(file.path, sparse.patterns)
  ) {
    return i18n.t("common:advancedRepo.outsideSparse");
  }

  return null;
};

export const findGuardedFile = (
  files: FileChange[],
  changes: WorkingChanges,
): FileChange | undefined => files.find((file) => !!fileWriteGuard(file, changes));

/** `git add -A` also stages unmerged files, conflict markers and all. */
export const stageAllGuardMessage = (changes: WorkingChanges): string | null =>
  changes.conflicted.length > 0
    ? i18n.t("common:advancedRepo.stageAllConflicts")
    : fileWriteGuard(findGuardedFile(changes.unstaged, changes), changes);

/** A merge, rebase, … (or bare unmerged paths) a whole-tree reset would drop. */
const operationGuard = (changes: WorkingChanges, operationActive: boolean): string | null =>
  operationActive || changes.conflicted.length > 0 ? i18n.t("common:advancedRepo.operationOpen") : null;

export const unstageAllGuardMessage = (changes: WorkingChanges, operationActive: boolean): string | null =>
  operationGuard(changes, operationActive) ??
  fileWriteGuard(findGuardedFile(changes.staged, changes), changes);

export const stashAllGuardMessage = (changes: WorkingChanges, operationActive: boolean): string | null =>
  operationGuard(changes, operationActive) ?? guardedAdvancedWriteMessage(changes);

/** Taking a resolved file out of the index would leave the other side's changes
 * out of the merge commit without a word; only the conflict view can reopen it. */
export const operationFileGuard = (
  operation: { files: { path: string }[] } | null,
  paths: string[],
): string | null =>
  operation?.files.some((file) => paths.includes(file.path))
    ? i18n.t("common:advancedRepo.operationFile")
    : null;

export const guardedAdvancedWriteMessage = (changes: WorkingChanges): string | null => {
  const first = findGuardedFile([...changes.unstaged, ...changes.staged], changes);
  if (first) return fileWriteGuard(first, changes);
  const submodule = advancedState(changes).submodules.find(
    (entry) => entry.dirty || !entry.initialized,
  );
  if (submodule) return i18n.t("common:advancedRepo.submoduleStatusGuard", { status: submodule.status });
  return null;
};

/** Whole-tree discard needs a committed restore tree and cannot preserve
 * sparse-index entries safely. Keep this
 * stricter than ordinary stage/stash guards, which intentionally allow writes
 * to visible paths inside the sparse checkout. */
export const discardAllGuardMessage = (
  changes: WorkingChanges,
  unborn = false,
  /** A merge, rebase, … is still open: a hard reset would silently drop it. */
  operationActive = false,
): string | null => {
  if (operationActive || changes.conflicted.length > 0) {
    return i18n.t("common:advancedRepo.discardAllOperation");
  }
  if (unborn) {
    return i18n.t("common:advancedRepo.discardAllUnborn");
  }
  if (advancedState(changes).sparseCheckout.enabled) {
    return i18n.t("common:advancedRepo.discardAllSparse");
  }
  return guardedAdvancedWriteMessage(changes);
};

const pathIsInSparseCheckout = (path: string, patterns: string[]): boolean => {
  if (patterns.length === 0) return true;
  let included = false;

  for (const rawPattern of patterns) {
    const pattern = rawPattern.trim();
    if (!pattern || pattern.startsWith("#")) continue;
    const negated = pattern.startsWith("!");
    const body = negated ? pattern.slice(1) : pattern;
    if (sparsePatternMatches(path, body)) included = !negated;
  }

  return included;
};

const sparsePatternMatches = (path: string, rawPattern: string): boolean => {
  const pattern = rawPattern.replace(/^\/+/, "");
  if (pattern === "*") return !path.includes("/");
  if (pattern === "*/") return path.includes("/");
  if (pattern.endsWith("/**")) return path.startsWith(pattern.slice(0, -3));
  if (pattern.endsWith("/")) return path.startsWith(pattern);
  if (pattern.includes("*")) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
    return new RegExp(`^${escaped}$`).test(path);
  }
  return path === pattern || path.startsWith(`${pattern}/`);
};
