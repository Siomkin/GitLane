import { RefKind, type RefLabel } from "@/lib/api";

// Current branch first, then local branches / groups, remotes, and finally tags.
const REF_RANK: Record<RefLabel["kind"], number> = {
  [RefKind.Head]: 0,
  [RefKind.Branch]: 1,
  [RefKind.Remote]: 2,
  [RefKind.Tag]: 3,
};

/** One rendered slot in a commit's ref cluster: either a lone ref or a local
 * branch grouped with its in-sync remote-tracking ref(s) of the same name. */
export type ClusterItem =
  | { type: "single"; ref: RefLabel }
  | { type: "group"; base: string; local: RefLabel; remotes: RefLabel[] };

/** Stable React key for a {@link ClusterItem} across row and popover renders. */
export function clusterItemKey(item: ClusterItem): string {
  return item.type === "group" ? `group:${item.base}` : `${item.ref.kind}:${item.ref.name}`;
}

/** Strip the remote name from a remote-tracking ref so it can be matched against
 * a local branch: `origin/develop` → `develop`, `origin/feature/x` → `feature/x`. */
export function remoteBase(name: string): string {
  const slash = name.indexOf("/");
  return slash === -1 ? name : name.slice(slash + 1);
}

/** Group a commit's refs for display. A local branch and the remote-tracking
 * ref(s) of the same name collapse into one group — they're on this row, so by
 * definition they're in sync; the moment they diverge they move to different
 * rows and separate on their own. Everything else (local-only branches,
 * unmatched remotes, tags) passes through as a single. Ordered current-first,
 * then branches/groups, remotes, tags (`Array.sort` is stable, so insertion
 * order is preserved within a rank). */
export function buildClusterItems(
  refs: RefLabel[],
  currentBranch: string | null,
): ClusterItem[] {
  if (refs.length === 0) return [];
  const visible = refs.filter((r) => r.kind !== RefKind.Head);
  const branches = visible.filter((r) => r.kind === RefKind.Branch);
  const remotes = visible.filter((r) => r.kind === RefKind.Remote);
  const others = visible.filter((r) => r.kind !== RefKind.Branch && r.kind !== RefKind.Remote);

  const remotesByBase = new Map<string, RefLabel[]>();
  for (const r of remotes) {
    const b = remoteBase(r.name);
    const list = remotesByBase.get(b);
    if (list) list.push(r);
    else remotesByBase.set(b, [r]);
  }

  const out: ClusterItem[] = [];
  const grouped = new Set<string>();
  for (const br of branches) {
    const matched = remotesByBase.get(br.name);
    if (matched && matched.length > 0) {
      out.push({ type: "group", base: br.name, local: br, remotes: matched });
      grouped.add(br.name);
    } else {
      out.push({ type: "single", ref: br });
    }
  }
  for (const [b, list] of remotesByBase) {
    if (grouped.has(b)) continue;
    for (const r of list) out.push({ type: "single", ref: r });
  }
  for (const r of others) out.push({ type: "single", ref: r });

  const rank = (it: ClusterItem) =>
    it.type === "group"
      ? it.base === currentBranch
        ? -1
        : REF_RANK.branch
      : isCurrentRef(it.ref, currentBranch)
        ? -1
        : REF_RANK[it.ref.kind];
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Only a local branch can be the checked-out one: a tag (or remote) that
 * happens to share the current branch's name is not "current". */
export const isCurrentRef = (ref: RefLabel, currentBranch: string | null | undefined): boolean =>
  ref.kind === RefKind.Branch && ref.name === currentBranch;

/** Default badge slot cap inline beside the commit summary (3 slots: up to 3 pills, or 2 + `+N`). */
export const DEFAULT_INLINE_MAX_VISIBLE = 3;

/** Tighter badge slot cap inline when the Commit message column is narrow (< 320px). */
export const NARROW_INLINE_MAX_VISIBLE = 2;

/** Default badge slot cap inside the dedicated Branch / Tag column (2 slots: up to 2 pills, or 1 + `+N`). */
export const DEFAULT_COLUMN_MAX_VISIBLE = 2;

const NARROW_COLUMN_MAX_PX = 180;
const WIDE_COLUMN_MIN_PX = 280;
const NARROW_INLINE_MAX_PX = 320;

/** Width-aware badge cap for the dedicated Branch / Tag column. */
export function columnMaxVisibleForWidth(widthPx: number): number {
  if (widthPx < NARROW_COLUMN_MAX_PX) return 1;
  if (widthPx >= WIDE_COLUMN_MIN_PX) return DEFAULT_INLINE_MAX_VISIBLE;
  return DEFAULT_COLUMN_MAX_VISIBLE;
}

/** Width-aware badge cap for inline refs inside the Commit message cell.
 * Tightens to {@link NARROW_INLINE_MAX_VISIBLE} (1 priority pill + `+N`) below 320px so narrow
 * cells (~240px min) avoid squeezing multiple combined pills; defaults to
 * {@link DEFAULT_INLINE_MAX_VISIBLE} when width is unknown or `>= 320px`. */
export function inlineMaxVisibleForWidth(widthPx?: number): number {
  if (widthPx !== undefined && widthPx < NARROW_INLINE_MAX_PX) return NARROW_INLINE_MAX_VISIBLE;
  return DEFAULT_INLINE_MAX_VISIBLE;
}

export interface ClusterPopoverInput<TWorktree> {
  isDetachedHead: boolean;
  items: readonly ClusterItem[];
  detachedWorktrees: readonly TWorktree[];
}

export interface ClusterDisplayInput<TWorktree> extends ClusterPopoverInput<TWorktree> {
  /** Maximum badges shown directly on the row when no overflow occurs (defaults to
   * {@link DEFAULT_INLINE_MAX_VISIBLE}). When items overflow, at most `Math.max(1, maxVisible - 1)`
   * priority badge slots stay visible alongside the `+N` trigger (so `maxVisible = 1` intentionally
   * keeps 1 highest-priority badge plus `+N`). */
  maxVisible?: number;
  /** Local branch name of a combined group requested to split inline on the row. */
  expandedBase?: string | null;
}

export interface ClusterDisplayPartition<TWorktree> {
  showDetachedHead: boolean;
  visibleItems: ClusterItem[];
  visibleWorktrees: TWorktree[];
  /** The `expandedBase` that fits inline, or `null` when collapsed (none requested or won't fit). */
  inlineExpandedBase: string | null;
  overflowCount: number;
  totalCount: number;
}

const slotCost = (item: ClusterItem, expandedBase: string | null): number =>
  item.type === "group" && item.base === expandedBase ? 1 + item.remotes.length : 1;

/** Report whether splitting combined group `base` fits within the row's `maxVisible` cap:
 * either all badges fit expanded with no `+N`, or the slots up to and including the expanded
 * group fit within the overflow pill budget `Math.max(1, cap - 1)`. */
export function canExpandGroupInline<TWorktree>(
  {
    isDetachedHead,
    items,
    detachedWorktrees,
    maxVisible = DEFAULT_INLINE_MAX_VISIBLE,
  }: ClusterDisplayInput<TWorktree>,
  base: string,
): boolean {
  const groupIndex = items.findIndex((it) => it.type === "group" && it.base === base);
  if (groupIndex === -1) return false;
  const group = items[groupIndex];
  if (group.type !== "group") return false;

  const cap = Math.max(1, maxVisible);
  const detachedSlots = isDetachedHead ? 1 : 0;
  const expandedTotalSlots =
    detachedSlots + items.length + group.remotes.length + detachedWorktrees.length;
  if (expandedTotalSlots <= cap) return true;

  const pillSlotBudget = Math.max(1, cap - 1);
  const slotsUpToGroup = detachedSlots + groupIndex + 1 + group.remotes.length;
  return slotsUpToGroup <= pillSlotBudget;
}

/** Partition a commit's prioritized ref cluster into row-visible pills and an exact `+N` overflow count.
 * Preserves priority: detached HEAD → current branch → local branches/groups → remotes → tags → worktrees.
 * `maxVisible` is the maximum badges shown directly on the row when no overflow occurs; when badges
 * exceed `maxVisible`, `Math.max(1, maxVisible - 1)` priority badge slots stay visible plus `+N`
 * (so `maxVisible = 1` keeps 1 highest-priority badge + `+N`). An expanded combined group counts as
 * `1 + remotes.length` slots and collapses (`inlineExpandedBase: null`) if it cannot fit inline. */
export function partitionClusterDisplay<TWorktree>(
  input: ClusterDisplayInput<TWorktree>,
): ClusterDisplayPartition<TWorktree> {
  const {
    isDetachedHead,
    items,
    detachedWorktrees,
    maxVisible = DEFAULT_INLINE_MAX_VISIBLE,
    expandedBase = null,
  } = input;
  const detachedCount = isDetachedHead ? 1 : 0;
  const totalCount = detachedCount + items.length + detachedWorktrees.length;
  if (totalCount === 0) {
    return {
      showDetachedHead: false,
      visibleItems: [],
      visibleWorktrees: [],
      inlineExpandedBase: null,
      overflowCount: 0,
      totalCount: 0,
    };
  }

  const cap = Math.max(1, maxVisible);
  const inlineExpandedBase =
    expandedBase && canExpandGroupInline(input, expandedBase) ? expandedBase : null;

  let totalSlots = detachedCount + detachedWorktrees.length;
  for (const item of items) totalSlots += slotCost(item, inlineExpandedBase);

  let remaining = totalSlots <= cap ? totalSlots : Math.max(1, cap - 1);
  const showDetachedHead = isDetachedHead && remaining > 0;
  if (showDetachedHead) remaining -= 1;

  const visibleItems: ClusterItem[] = [];
  for (const item of items) {
    const cost = slotCost(item, inlineExpandedBase);
    if (cost > remaining) break;
    visibleItems.push(item);
    remaining -= cost;
  }

  const visibleWorktrees = detachedWorktrees.slice(0, remaining);
  const overflowCount =
    (isDetachedHead && !showDetachedHead ? 1 : 0) +
    (items.length - visibleItems.length) +
    (detachedWorktrees.length - visibleWorktrees.length);

  return {
    showDetachedHead,
    visibleItems,
    visibleWorktrees,
    inlineExpandedBase,
    overflowCount,
    totalCount,
  };
}

export interface ClusterPopoverSections<TWorktree> {
  hasDetachedHead: boolean;
  branches: ClusterItem[];
  tags: ClusterItem[];
  worktrees: TWorktree[];
}

/** Group a commit's full ref cluster into popover sections (Branches, Tags, Worktrees) in priority order. */
export function groupClusterSections<TWorktree>({
  isDetachedHead,
  items,
  detachedWorktrees,
}: ClusterPopoverInput<TWorktree>): ClusterPopoverSections<TWorktree> {
  const branches: ClusterItem[] = [];
  const tags: ClusterItem[] = [];
  for (const item of items) {
    if (item.type === "single" && item.ref.kind === RefKind.Tag) tags.push(item);
    else branches.push(item);
  }
  return { hasDetachedHead: isDetachedHead, branches, tags, worktrees: [...detachedWorktrees] };
}
