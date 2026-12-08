import { BranchKind, type ResetMode } from "./api";
import { i18n } from "./i18n/instance";
import { trimTrailingSeparators } from "./paths";

/** A drag source is always a local or remote-tracking branch — same vocabulary
 * as `BranchKind`. */
export type BranchRefKind = BranchKind;

export interface BranchDragRef {
  name: string;
  kind: BranchRefKind;
}

/** Kind of a graph drop target: a branch (local/remote) or a bare commit.
 * Compare against `GraphTargetKind.Commit`, not `"commit"`. */
export const GraphTargetKind = {
  Local: BranchKind.Local,
  Remote: BranchKind.Remote,
  Commit: "commit",
} as const;
export type GraphTargetKind = (typeof GraphTargetKind)[keyof typeof GraphTargetKind];

export type GraphDropTarget =
  | { kind: typeof GraphTargetKind.Local; name: string }
  | { kind: typeof GraphTargetKind.Remote; name: string }
  | { kind: typeof GraphTargetKind.Commit; sha: string; shortSha: string };

export interface FastForwardMoves {
  /** The local target branch can move forward to the dragged source ref. */
  targetToSource: boolean;
  /** The dragged local branch can move forward to the drop target. */
  sourceToTarget: boolean;
}

export type GraphActionKind =
  | "fast-forward-target"
  | "fast-forward-source"
  | "merge-target"
  | "rebase-target"
  | "reset-target"
  | "rebase-source"
  | "reset-source";

export interface GraphActionSpec {
  kind: GraphActionKind;
  label: string;
  sub: string;
  /** The reset mode, set on the reset rows only — one row per mode so the
   * drop menu offers the same soft/mixed/hard trio as the branch and commit
   * context menus (ADR 0004, issue #696). */
  mode?: ResetMode;
}

/** The reset modes in the order every reset menu shows them, with the shared
 * per-mode labels from the context-menu submenu — the drop menu's mode rows
 * reuse those exact strings so ADR 0004's "reads identically" holds here too. */
const RESET_MODES: readonly ResetMode[] = ["soft", "mixed", "hard"];
const RESET_MODE_LABEL_KEY = {
  soft: "navigation:menus.resetSubmenu.softLabel",
  mixed: "navigation:menus.resetSubmenu.mixedLabel",
  hard: "navigation:menus.resetSubmenu.hardLabel",
} as const;

/** One row per reset mode: the visible line is the shared mode label, the
 * tooltip/accessible name the full "reset X to Y" sentence with the mode
 * appended so the three rows stay distinguishable to assistive tech. */
function resetSpecs(
  kind: Extract<GraphActionKind, "reset-source" | "reset-target">,
  sentence: { from: string; to: string },
): GraphActionSpec[] {
  return RESET_MODES.map((mode) => {
    const modeLabel = i18n.t(RESET_MODE_LABEL_KEY[mode]).toString();
    return {
      kind,
      mode,
      label: `${i18n.t("common:graphActions.reset", sentence)} · ${modeLabel}`,
      sub: modeLabel,
    };
  });
}

export interface WorktreeRef {
  path: string;
  branch: string | null;
}

/** Find another worktree that already owns `branch`. Git refuses to check out
 * one branch in two worktrees, including when the other owner is the main
 * worktree. */
export function findOtherBranchWorktree(
  worktrees: WorktreeRef[],
  branch: string,
  currentWorkdir: string,
): WorktreeRef | null {
  const current = trimTrailingSeparators(currentWorkdir);
  return worktrees.find(
    (worktree) =>
      worktree.branch === branch &&
      trimTrailingSeparators(worktree.path) !== current,
  ) ?? null;
}

/** Pure policy for the graph drag menu. The drag gesture fixes the direction:
 * the dragged ref is the actor, so the operation moves it onto the drop target
 * — never the reverse. Offering both directions would let a drop silently move
 * the target instead, the exact confusion this menu must avoid.
 *
 * Only local branches can be mutated. Commits and remote refs are read-only drop
 * targets: a dragged local branch moves onto them (fast-forward / rebase / reset).
 * A local drop target adds a merge option, still integrating the dragged branch
 * into the target.
 *
 * A remote source still cannot be mutated in place. Merge / fast-forward / reset
 * therefore move the local target onto the remote. Rebase is the exception: when
 * the remote's local counterpart is a *different* branch than the drop target,
 * rebase moves that counterpart onto the target (check it out / create it first)
 * instead of rebasing the target onto the remote. Dropping a remote on its own
 * counterpart, or when the counterpart name is unknown, keeps the old
 * feed-the-target rebase. */
export function buildGraphActionSpecs(
  source: BranchDragRef,
  target: GraphDropTarget,
  ff: FastForwardMoves,
  sourceLocalName?: string | null,
): GraphActionSpec[] {
  // A commit or a remote-tracking ref is a fixed point: only the dragged local
  // branch can move onto it. The label reads the target's short sha (commit) or
  // ref name (remote).
  if (target.kind === GraphTargetKind.Commit || target.kind === GraphTargetKind.Remote) {
    if (source.kind !== BranchKind.Local) return [];
    const at = target.kind === GraphTargetKind.Commit ? target.shortSha : target.name;
    return [
      ...(ff.sourceToTarget
        ? [{
            kind: "fast-forward-source" as const,
            label: i18n.t("common:graphActions.fastForward", { from: source.name, to: at }),
            sub: i18n.t("common:graphActions.fastForwardSourceSub"),
          }]
        : []),
      {
        kind: "rebase-source",
        label: i18n.t("common:graphActions.rebase", { from: source.name, to: at }),
        sub: i18n.t("common:graphActions.rebaseSourceSub"),
      },
      ...resetSpecs("reset-source", { from: source.name, to: at }),
    ];
  }

  // Local source dropped on a local target: the dragged branch moves onto the
  // target. Single direction — the target is never rebased/reset here.
  if (source.kind === BranchKind.Local) {
    return [
      ...(ff.sourceToTarget
        ? [{
            kind: "fast-forward-source" as const,
            label: i18n.t("common:graphActions.fastForward", { from: source.name, to: target.name }),
            sub: i18n.t("common:graphActions.fastForwardSourceSub"),
          }]
        : []),
      {
        kind: "merge-target",
        label: i18n.t("common:graphActions.merge", { from: source.name, to: target.name }),
        sub: i18n.t("common:graphActions.mergeSub"),
      },
      {
        kind: "rebase-source",
        label: i18n.t("common:graphActions.rebase", { from: source.name, to: target.name }),
        sub: i18n.t("common:graphActions.rebaseSourceSub"),
      },
      ...resetSpecs("reset-source", { from: source.name, to: target.name }),
    ];
  }

  // Remote source feeding a local target. Merge / FF / reset still move the
  // target (the remote ref itself is read-only). Rebase of a *different*
  // counterpart replays that local branch onto the target instead.
  const rebaseCounterpart = sourceLocalName != null
    && sourceLocalName !== ""
    && sourceLocalName !== target.name;
  return [
    ...(ff.targetToSource
      ? [{
          kind: "fast-forward-target" as const,
          label: i18n.t("common:graphActions.fastForward", { from: target.name, to: source.name }),
          sub: i18n.t("common:graphActions.fastForwardTargetSub"),
        }]
      : []),
    {
      kind: "merge-target",
      label: i18n.t("common:graphActions.merge", { from: source.name, to: target.name }),
      sub: i18n.t("common:graphActions.mergeSub"),
    },
    rebaseCounterpart
      ? {
          kind: "rebase-source" as const,
          label: i18n.t("common:graphActions.rebase", { from: sourceLocalName, to: target.name }),
          sub: i18n.t("common:graphActions.rebaseCounterpartSub", { branch: sourceLocalName }),
        }
      : {
          kind: "rebase-target" as const,
          label: i18n.t("common:graphActions.rebase", { from: target.name, to: source.name }),
          sub: i18n.t("common:graphActions.rebaseTargetSub"),
        },
    ...resetSpecs("reset-target", { from: target.name, to: source.name }),
  ];
}
