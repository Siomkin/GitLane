// Pure decision model for the graph's ref pills (GL-191): which glyph a pill
// shows, which tone classes it wears, whether/how it drags, and its tooltip.
// Extracted from RefPill/CombinedRefPill so the visual policy is testable as a
// matrix without a render — the leaves keep the SVGs and the store wiring
// (useBranchWorktree stays a hook; its result feeds `worktreeName` +
// `worktreeDirty` here).
// No React, no IPC.
import { BranchKind, RefKind, type RefLabel } from "@/lib/api";
import type { BranchRefKind } from "@/lib/graphActions";
import { i18n } from "@/lib/i18n/instance";
import { TagRemoteStatus } from "@/lib/tagRemoteStatus";

/** Glyph discriminant — the components map these to the actual SVGs. */
export type RefPillIcon = "current" | "tag" | "remote" | "worktree" | "branch";

export interface RefPillModel {
  /** Drag payload kind for branch and remote-tracking refs; tags are null. */
  dragKind: BranchRefKind | null;
  icon: RefPillIcon;
  /** The pill's full class string (base + tone variant). */
  className: string;
  /** Trail the amber uncommitted-work dot: the branch lives in another worktree
   * *and* that worktree is dirty. Never on the current branch — the open
   * worktree's own uncommitted work is the WIP row at the top of this graph. */
  dirty: boolean;
  /** Remote presence classification for tag pills (`unknown` for non-tags). */
  tagStatus: TagRemoteStatus;
  /** Tooltip for other-worktree branches or classified tags. */
  title: string | undefined;
}

const PILL_BASE =
  "flex items-center gap-1 h-[22px] rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 select-none overflow-hidden max-w-[220px]";

/** Tone precedence mirrors the render: current wins, then tag, remote, local.
 * `worktreeDirty` only means anything alongside a `worktreeName` — it is that
 * worktree's uncommitted-work flag, not this branch's. */
export function refPillModel(
  refLabel: RefLabel,
  current: boolean,
  worktreeName: string | null,
  worktreeDirty = false,
  tagStatus: TagRemoteStatus = TagRemoteStatus.Unknown,
  tagRemote: string | null = null,
): RefPillModel {
  const dragKind: BranchRefKind | null =
    refLabel.kind === RefKind.Branch
      ? BranchKind.Local
      : refLabel.kind === RefKind.Remote
        ? BranchKind.Remote
        : null;

  const effectiveTagStatus =
    !current && refLabel.kind === RefKind.Tag ? tagStatus : TagRemoteStatus.Unknown;

  const tagStyle =
    effectiveTagStatus === TagRemoteStatus.LocalOnly
      ? "pl-1.5 pr-2 bg-amber-50/70 dark:bg-amber-950/60 border border-dashed border-amber-400/80 dark:border-amber-400/45 text-amber-700 dark:text-amber-300"
      : "pl-1.5 pr-2 bg-amber-50 dark:bg-amber-950 border border-amber-300/70 dark:border-amber-400/25 text-amber-700 dark:text-amber-300";

  const style = current
    ? "pl-1 pr-2 bg-[var(--accent)] text-white shadow-sm cursor-grab active:cursor-grabbing"
    : refLabel.kind === RefKind.Tag
      ? tagStyle
      : refLabel.kind === RefKind.Remote
        ? "pl-1.5 pr-2 bg-[var(--pill-remote-bg)] border border-[var(--pill-remote-bd)] text-[color:var(--pill-remote-text)] cursor-grab active:cursor-grabbing"
        : "pl-1.5 pr-2 bg-white dark:bg-neutral-700 border border-black/10 dark:border-white/10 text-neutral-700 dark:text-neutral-200 shadow-sm cursor-grab active:cursor-grabbing";

  // Icon precedence mirrors the render: current, tag, remote, then the
  // worktree glyph for a branch living in another checkout, else the fork.
  const icon: RefPillIcon = current
    ? "current"
    : refLabel.kind === RefKind.Tag
      ? "tag"
      : refLabel.kind === RefKind.Remote
        ? "remote"
        : worktreeName
          ? "worktree"
          : "branch";

  // The worktree tooltip (and its dot) belong to non-current local branches
  // only. The hook's enabled-gate already guarantees that in the app; gating
  // here too keeps the pure model safe for arbitrary callers.
  const inOtherWorktree = refLabel.kind === RefKind.Branch && !current && !!worktreeName;
  const dirty = inOtherWorktree && worktreeDirty;
  const remoteLabel = tagRemote ?? "origin";
  const tagTitle =
    effectiveTagStatus === TagRemoteStatus.Synced
      ? i18n.t("graph:rows.tagSyncedTitle", { tag: refLabel.name, remote: remoteLabel })
      : effectiveTagStatus === TagRemoteStatus.LocalOnly
        ? i18n.t("graph:rows.tagLocalOnlyTitle", { tag: refLabel.name, remote: remoteLabel })
        : effectiveTagStatus === TagRemoteStatus.Diverged
          ? i18n.t("graph:rows.tagDivergedTitle", { tag: refLabel.name, remote: remoteLabel })
          : undefined;
  return {
    dragKind,
    icon,
    className: `${PILL_BASE} ${style}`,
    dirty,
    tagStatus: effectiveTagStatus,
    title: inOtherWorktree
      ? i18n.t(
          dirty ? "graph:rows.checkedOutInWorktreeDirty" : "graph:rows.checkedOutInWorktree",
          { branch: refLabel.name, worktree: worktreeName },
        )
      : tagTitle,
  };
}

export interface CombinedRefPillModel {
  /** Collapsed grouped pills never show tag/remote glyphs. */
  icon: Extract<RefPillIcon, "current" | "worktree" | "branch">;
  className: string;
  /** Trail the amber uncommitted-work dot — see {@link RefPillModel.dirty}. */
  dirty: boolean;
  /** The trailing remote-count chip's accessible label, e.g. "2 remotes". */
  remoteLabel: string;
  title: string;
}

const COMBINED_BASE =
  "flex items-center gap-1 h-[22px] rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 select-none overflow-hidden max-w-[240px] cursor-grab active:cursor-grabbing";

/** The collapsed local+remote(s) pill: acts as the local branch, so its glyph
 * follows the local branch's state (current / other-worktree / plain). */
export function combinedRefPillModel(
  localName: string,
  remoteCount: number,
  current: boolean,
  worktreeName: string | null,
  worktreeDirty = false,
): CombinedRefPillModel {
  const style = current
    ? "pl-1 pr-1 bg-[var(--accent)] text-white shadow-sm"
    : "pl-1.5 pr-1 bg-white dark:bg-neutral-700 border border-black/10 dark:border-white/10 text-neutral-700 dark:text-neutral-200 shadow-sm";
  const remoteLabel = i18n.t("graph:rows.remoteCount", { count: remoteCount });
  const inOtherWorktree = !current && !!worktreeName;
  const dirty = inOtherWorktree && worktreeDirty;
  return {
    icon: current ? "current" : worktreeName ? "worktree" : "branch",
    className: `${COMBINED_BASE} ${style}`,
    dirty,
    remoteLabel,
    // The tooltip doubles as the pill's aria-label, so the worktree it lives in
    // — and whether work is sitting there uncommitted — has to be spelled out
    // for anyone who can't see the glyph or the dot.
    title: inOtherWorktree
      ? i18n.t(
          dirty
            ? "graph:rows.combinedPillTitleWithWorktreeDirty"
            : "graph:rows.combinedPillTitleWithWorktree",
          { local: localName, remoteLabel, worktree: worktreeName },
        )
      : i18n.t("graph:rows.combinedPillTitle", { local: localName, remoteLabel }),
  };
}
