import { i18n, type NamespacedKey } from "./instance";

const EXACT_PREVIEW_LINES: Readonly<Record<string, NamespacedKey>> = {
  "Files that will be reset or removed": "graph:dialogs.preview.filesResetOrRemoved",
  "Nested Git repositories that will be preserved": "graph:dialogs.preview.nestedReposPreserved",
  "The working tree is already clean.": "graph:dialogs.preview.workingTreeClean",
  "No removable working-tree changes were found outside the protected nested repositories.":
    "graph:dialogs.preview.noRemovableOutsideNested",
  "Discard every staged, unstaged, and removable untracked working-tree change":
    "graph:dialogs.preview.discardAllSummary",
  "Tracked edits may be recoverable only if they were previously committed or stashed.":
    "graph:dialogs.preview.discardTrackedWarning",
  "Untracked files Git can remove are not recoverable from the reflog; empty directories are preserved.":
    "graph:dialogs.preview.discardUntrackedWarning",
  "Nested Git repositories are protected and will remain after other changes are discarded.":
    "graph:dialogs.preview.discardNestedWarning",
  "Both rename paths in the index and worktree will be restored from HEAD.":
    "graph:dialogs.preview.discardRenameStaged",
  "The index version at the old path will be preserved.":
    "graph:dialogs.preview.discardRenameUnstaged",
  "Both the index and worktree copy will be restored from HEAD.":
    "graph:dialogs.preview.discardStagedInHead",
  "The staged-new file will be removed from both the index and worktree.":
    "graph:dialogs.preview.discardStagedNew",
  "The staged/index version will be preserved in both the index and worktree.":
    "graph:dialogs.preview.discardUnstagedIndexPresent",
  "The intent-to-add entry and its worktree file will be removed.":
    "graph:dialogs.preview.discardUnstagedIntentToAdd",
  "The untracked worktree file will be removed.": "graph:dialogs.preview.discardUnstagedUntracked",
  "These file changes cannot be recovered by GitLane.": "graph:dialogs.preview.discardFileWarning",
  "No commits are shown ahead of the current HEAD.": "graph:dialogs.preview.deleteBranchNoUnmerged",
  "Commits ahead of current HEAD": "graph:dialogs.preview.commitsAheadOfHead",
  "The branch ref is removed; commits survive only while another ref or the reflog keeps them reachable.":
    "graph:dialogs.preview.deleteBranchWarning",
  "The server-side branch is deleted for everyone using that remote.":
    "graph:dialogs.preview.deleteRemoteDetail",
  "GitLane cannot recover a deleted server-side branch unless its commit is still available locally or on another remote ref.":
    "graph:dialogs.preview.deleteRemoteWarning",
  "Local-only commits to publish": "graph:dialogs.preview.forcePushLocalCommits",
  "--force-with-lease aborts if the remote destination no longer matches this preview.":
    "graph:dialogs.preview.forcePushLeaseWarning",
  "No remote-only commits are visible from the local tracking ref.":
    "graph:dialogs.preview.forcePushNoRemoteOnly",
  "Remote-only commits that may be replaced": "graph:dialogs.preview.forcePushRemoteCommits",
  "No commits are currently ahead of the target.": "graph:dialogs.preview.resetNoCommitsAhead",
  "Commits no longer on the branch tip": "graph:dialogs.preview.resetCommitsDropped",
  "Files changed by those commits": "graph:dialogs.preview.resetFilesChanged",
  "Soft reset keeps those commit changes staged.": "graph:dialogs.preview.resetSoftDetail",
  "Mixed reset keeps those commit changes in the working tree, unstaged.":
    "graph:dialogs.preview.resetMixedDetail",
  "Hard reset also discards uncommitted tracked-file changes.":
    "graph:dialogs.preview.resetHardWarning",
  "Uncommitted tracked changes that will be lost": "graph:dialogs.preview.resetTrackedLost",
  "Untracked files or directories in the target's way that may be deleted":
    "graph:dialogs.preview.resetUntrackedObstructed",
  "The previous HEAD remains recoverable from the reflog while Git keeps it locally.":
    "graph:dialogs.preview.resetReflogWarning",
};

const RESET_MODE_KEYS: Readonly<Record<string, NamespacedKey>> = {
  soft: "graph:dialogs.preview.resetModeSoft",
  mixed: "graph:dialogs.preview.resetModeMixed",
  hard: "graph:dialogs.preview.resetModeHard",
};

const PREVIEW_PATTERNS: readonly {
  regex: RegExp;
  translate: (m: RegExpExecArray) => string;
}[] = [
  {
    regex: /^… and (\d+) more$/,
    translate: (m) => i18n.t("graph:dialogs.preview.moreItems", { count: Number(m[1]) }),
  },
  {
    regex: /^Local branch (.+) points at (.+)\.$/,
    translate: (m) => i18n.t("graph:dialogs.preview.localBranchPointsAt", { branch: m[1], tip: m[2] }),
  },
  {
    regex: /^Delete local branch (.+)$/,
    translate: (m) => i18n.t("graph:dialogs.preview.deleteLocalBranchSummary", { branch: m[1] }),
  },
  {
    regex: /^Remote-tracking ref (.+) currently points at (.+)\.$/,
    translate: (m) => i18n.t("graph:dialogs.preview.remoteTrackingPointsAt", { ref: m[1], tip: m[2] }),
  },
  {
    regex: /^Delete (.+) on (.+)$/,
    translate: (m) => i18n.t("graph:dialogs.preview.deleteRemoteSummary", { branch: m[1], remote: m[2] }),
  },
  {
    regex: /^Discard rename (.+) → (.+)$/,
    translate: (m) => i18n.t("graph:dialogs.preview.discardRenameSummary", { previous: m[1], file: m[2] }),
  },
  {
    regex: /^Unstage and discard changes in (.+)$/,
    translate: (m) => i18n.t("graph:dialogs.preview.discardStagedSummary", { file: m[1] }),
  },
  {
    regex: /^Discard unstaged changes in (.+)$/,
    translate: (m) => i18n.t("graph:dialogs.preview.discardUnstagedSummary", { file: m[1] }),
  },
  {
    regex: /^Pushes local (.+) \(([^)]+)\) to (.+) at (.+) using refspec (.+)\.$/,
    translate: (m) =>
      i18n.t("graph:dialogs.preview.forcePushDetail", {
        branch: m[1],
        tip: m[2],
        remote: m[3],
        destinationRef: m[4],
        refspec: m[5],
      }),
  },
  {
    regex: /^Push-destination tracking snapshot: (.+) \(([^)]+)\)\.$/,
    translate: (m) => i18n.t("graph:dialogs.preview.forcePushSnapshot", { ref: m[1], tip: m[2] }),
  },
  {
    regex: /^Force-push (.+) with lease$/,
    translate: (m) => i18n.t("graph:dialogs.preview.forcePushSummary", { branch: m[1] }),
  },
  {
    regex: /^Current branch\/HEAD will move to (.+)\.$/,
    translate: (m) => i18n.t("graph:dialogs.preview.resetHeadWillMove", { target: m[1] }),
  },
  {
    regex: /^(.+) will move to (.+)\.$/,
    translate: (m) => i18n.t("graph:dialogs.preview.resetBranchWillMove", { mover: m[1], target: m[2] }),
  },
  {
    regex: /^Reset (soft|mixed|hard) to (.+)$/,
    translate: (m) =>
      i18n.t("graph:dialogs.preview.resetSummary", {
        mode: String(i18n.t(RESET_MODE_KEYS[m[1]] as never)),
        target: m[2],
      }),
  },
];

/** Localize canonical English preview copy returned by Rust destructive-preview
 * commands while keeping unrecognized lines (commit subjects, raw paths, etc.)
 * verbatim. Resolved at render time so open dialogs follow live locale changes. */
export function localizePreviewLine(line: string): string {
  const exact = EXACT_PREVIEW_LINES[line];
  if (exact) return String(i18n.t(exact as never));
  if (line.endsWith(":")) {
    const header = EXACT_PREVIEW_LINES[line.slice(0, -1)];
    if (header) return `${String(i18n.t(header as never))}${i18n.t("graph:dialogs.preview.colonSuffix")}`;
  }
  for (const { regex, translate } of PREVIEW_PATTERNS) {
    const match = regex.exec(line);
    if (match) return translate(match);
  }
  return line;
}
