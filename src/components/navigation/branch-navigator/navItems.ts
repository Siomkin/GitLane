import { i18n } from "@/lib/i18n";
import { NavViewMode, type NavSectionKey } from "@/store/ui";
import { NavCategory, RowKind } from "./refs";
import { buildRefTree, flattenRefTree, splitRefPrefix } from "./refTree";
import type { NavRefItem, NavigatorSections, StashItem, WorktreeItem } from "./useNavigatorSections";

/* The list pane is virtualized, which needs one flat, indexable sequence rather
 * than nested sections. Everything the pane can render becomes an item here —
 * including the section headers and the pinned/unpinned separator, so their
 * heights are part of the same coordinate space as the rows. Pure: no React, no
 * stores, so the ordering and the height math are testable on their own. */

export const NavItemKind = {
  Header: "header",
  /** The Worktrees category's "Remove detached (N)" action, which stands alone
   * when there's no section header to hang it on. */
  Sweep: "sweep",
  /** The Tags category's standalone remote-status refresh control. */
  TagRefresh: "tagRefresh",
  /** The Remotes category's standalone "Add remote…" control. */
  AddRemote: "addRemote",
  Separator: "separator",
  Group: "group",
  Ref: "ref",
  Worktree: "worktree",
  Stash: "stash",
  /** A section whose last read failed: rendered above its (last good) rows so
   * the list never reads as "this repo has none". */
  Unavailable: "unavailable",
  /** A one-line note under a section's rows, e.g. that the list was capped. */
  Notice: "notice",
} as const;
export type NavItemKind = (typeof NavItemKind)[keyof typeof NavItemKind];

export type NavListItem =
  | {
      kind: typeof NavItemKind.Header;
      section: NavSectionKey;
      label: string;
      count: number;
      expanded: boolean;
      sweep: boolean;
      tagRefresh?: boolean;
    }
  | { kind: typeof NavItemKind.Sweep }
  | { kind: typeof NavItemKind.TagRefresh }
  | { kind: typeof NavItemKind.AddRemote }
  | { kind: typeof NavItemKind.Separator; section: string }
  | {
      kind: typeof NavItemKind.Group;
      rowKind: RowKind;
      key: string;
      path: string;
      label: string;
      depth: number;
      expanded: boolean;
      count: number;
      /** The remote this folder stands for; it gets the remote menu. */
      remoteOwner?: string;
    }
  | {
      kind: typeof NavItemKind.Ref;
      rowKind: RowKind;
      item: NavRefItem;
      depth?: number;
      displayName?: string;
      dimmedPrefix?: string;
    }
  | { kind: typeof NavItemKind.Worktree; item: WorktreeItem }
  | { kind: typeof NavItemKind.Stash; item: StashItem }
  | { kind: typeof NavItemKind.Unavailable; noun: string; message: string }
  | { kind: typeof NavItemKind.Notice; section: string; text: string };

/** Rendered heights in px, matching the row classes exactly — the virtualizer
 * places items from these, so a value that disagrees with the CSS shows up as
 * scroll drift. Rows sit flush (no margins); only the separator carries any. */
const HEIGHTS: Record<NavItemKind, number> = {
  [NavItemKind.Header]: 28, // h-7
  [NavItemKind.Sweep]: 28, // h-7
  [NavItemKind.TagRefresh]: 28, // h-7
  [NavItemKind.AddRemote]: 28, // h-7
  [NavItemKind.Separator]: 9, // h-px + my-1
  [NavItemKind.Group]: 30, // h-[30px]
  [NavItemKind.Ref]: 32, // h-8
  [NavItemKind.Worktree]: 44, // min-h-[2.75rem], single-line label + path
  [NavItemKind.Stash]: 32, // h-8
  [NavItemKind.Unavailable]: 32, // h-8
  [NavItemKind.Notice]: 32, // h-8
};

export function navItemHeight(item: NavListItem): number {
  return HEIGHTS[item.kind];
}

/** Stable per-item key — the virtualizer reuses DOM by key, so these must not
 * collide across sections (a branch and a tag can share a name). */
export function navItemKey(item: NavListItem, index: number): string {
  switch (item.kind) {
    case NavItemKind.Group:
      return `${item.kind}:${item.rowKind}:${item.path}`;
    case NavItemKind.Ref:
      return `${item.kind}:${item.rowKind}:${item.item.name}`;
    case NavItemKind.Worktree:
      return `${item.kind}:${item.item.wt.path}`;
    case NavItemKind.Stash:
      return `${item.kind}:${item.item.stash.index}`;
    case NavItemKind.Header:
      return `${item.kind}:${item.section}`;
    case NavItemKind.Unavailable:
      return `${item.kind}:${item.noun}`;
    // Separators repeat per section; the section name disambiguates them.
    case NavItemKind.Separator:
    case NavItemKind.Notice:
      return `${item.kind}:${item.section}`;
    default:
      return `${item.kind}:${index}`;
  }
}

interface RefTreeOptions {
  viewMode: NavViewMode;
  collapsedGroups: Readonly<Record<string, true>>;
  filtering: boolean;
}

const NO_COLLAPSED: Readonly<Record<string, true>> = {};
const NO_COLLAPSED_SECTIONS: Readonly<Partial<Record<NavSectionKey, true>>> = {};

const refItems = (
  section: NavigatorSections["locals"],
  rowKind: RowKind,
  sectionName: string,
  { viewMode, collapsedGroups, filtering }: RefTreeOptions,
): NavListItem[] => {
  if (viewMode !== NavViewMode.Tree) {
    return section.items.flatMap((item, index) =>
      index === section.separatorAt
        ? [
            { kind: NavItemKind.Separator, section: sectionName } as NavListItem,
            { kind: NavItemKind.Ref, rowKind, item },
          ]
        : [{ kind: NavItemKind.Ref, rowKind, item }],
    );
  }

  const hoisted: NavRefItem[] = [];
  const unpinned: NavRefItem[] = [];
  for (const item of section.items) {
    if (item.current || item.pinned) hoisted.push(item);
    else unpinned.push(item);
  }

  const hoistedRows: NavListItem[] = hoisted.map((item) => {
    const { prefix, leaf } = splitRefPrefix(item.name);
    return prefix !== null
      ? {
          kind: NavItemKind.Ref,
          rowKind,
          item,
          depth: 0,
          displayName: leaf,
          dimmedPrefix: prefix,
        }
      : {
          kind: NavItemKind.Ref,
          rowKind,
          item,
          depth: 0,
        };
  });

  const treeRows: NavListItem[] = flattenRefTree(buildRefTree(unpinned), {
    rowKind,
    collapsed: collapsedGroups,
    filtering,
  }).map((row): NavListItem =>
    row.kind === "group"
      ? {
          kind: NavItemKind.Group,
          rowKind,
          key: row.key,
          path: row.path,
          label: row.label,
          depth: row.depth,
          expanded: row.expanded,
          count: row.count,
          remoteOwner: row.remoteOwner,
        }
      : {
          kind: NavItemKind.Ref,
          rowKind,
          item: row.item,
          depth: row.depth,
          displayName: row.displayName,
        },
  );

  if (hoistedRows.length > 0 && treeRows.length > 0) {
    return [
      ...hoistedRows,
      { kind: NavItemKind.Separator, section: sectionName },
      ...treeRows,
    ];
  }
  return [...hoistedRows, ...treeRows];
};

/** The "Couldn't read <noun>" row, leading the section's last good rows. Hidden
 * while searching so "No stash matches X" stays truthful about the rows shown. */
const unavailableItems = (
  sections: NavigatorSections,
  section: "worktrees" | "stashes",
): NavListItem[] => {
  const message = sections.unavailable[section];
  return message === null || sections.filtering
    ? []
    : [{ kind: NavItemKind.Unavailable, noun: section, message }];
};

const worktreeItems = (sections: NavigatorSections): NavListItem[] => [
  ...unavailableItems(sections, "worktrees"),
  ...sections.worktrees.items.map((item): NavListItem => ({ kind: NavItemKind.Worktree, item })),
];

const stashItems = (sections: NavigatorSections): NavListItem[] => [
  ...unavailableItems(sections, "stashes"),
  ...sections.stashes.items.map((item): NavListItem => ({ kind: NavItemKind.Stash, item })),
  // Hidden while searching, like the unavailable row, so an empty search still
  // reaches "No stash matches X".
  ...(sections.stashesTruncated && !sections.filtering
    ? [
        {
          kind: NavItemKind.Notice,
          section: "stashes",
          text: i18n.t("navigation:navigator.stashesTruncated", { count: sections.stashes.total }),
        } as NavListItem,
      ]
    : []),
];

export interface BuildNavItemsOptions {
  showSweep: boolean;
  showTagRefresh?: boolean;
  viewMode?: NavViewMode;
  collapsedGroups?: Readonly<Record<string, true>>;
  collapsedSections?: Readonly<Partial<Record<NavSectionKey, true>>>;
}

/** Flatten the active category into the sequence the list pane renders. "All"
 * interleaves section headers (only for non-empty sections); a single category
 * is a flat list, with the worktree sweep promoted to its own row since there's
 * no header to carry it. */
export function buildNavItems(
  category: NavCategory,
  sections: NavigatorSections,
  {
    showSweep,
    showTagRefresh = false,
    viewMode = NavViewMode.Flat,
    collapsedGroups = NO_COLLAPSED,
    collapsedSections = NO_COLLAPSED_SECTIONS,
  }: BuildNavItemsOptions,
): NavListItem[] {
  const { locals, remotes, tags } = sections;
  const refOpts: RefTreeOptions = {
    viewMode,
    collapsedGroups,
    filtering: sections.filtering,
  };
  if (category === NavCategory.All) {
    const groups: {
      section: NavSectionKey;
      label: string;
      hasRows: boolean;
      buildRows: () => NavListItem[];
      count: number;
      sweep?: boolean;
      tagRefresh?: boolean;
    }[] = [
      {
        section: "branches",
        label: i18n.t("navigation:navigator.categories.branches"),
        hasRows: locals.items.length > 0,
        buildRows: () => refItems(locals, RowKind.Local, "Branches", refOpts),
        count: locals.items.length,
      },
      {
        section: "remotes",
        label: i18n.t("navigation:navigator.categories.remotes"),
        hasRows: remotes.items.length > 0,
        buildRows: () => refItems(remotes, RowKind.Remote, "Remotes", refOpts),
        count: remotes.items.length,
      },
      {
        section: "worktrees",
        label: i18n.t("navigation:navigator.categories.worktrees"),
        hasRows:
          sections.worktrees.items.length > 0 ||
          (!sections.filtering && sections.unavailable.worktrees !== null),
        buildRows: () => worktreeItems(sections),
        count: sections.worktrees.items.length,
        sweep: showSweep,
      },
      {
        section: "tags",
        label: i18n.t("navigation:navigator.categories.tags"),
        hasRows: tags.items.length > 0,
        buildRows: () => refItems(tags, RowKind.Tag, "Tags", refOpts),
        count: tags.items.length,
        tagRefresh: showTagRefresh,
      },
      {
        section: "stashes",
        label: i18n.t("navigation:navigator.categories.stashes"),
        hasRows:
          sections.stashes.items.length > 0 ||
          (!sections.filtering &&
            (sections.unavailable.stashes !== null || sections.stashesTruncated)),
        buildRows: () => stashItems(sections),
        count: sections.stashes.items.length,
      },
    ];
    return groups.flatMap((group) => {
      if (!group.hasRows) return [];
      const expanded = sections.filtering || !collapsedSections[group.section];
      const header: NavListItem = {
        kind: NavItemKind.Header,
        section: group.section,
        label: group.label,
        // Counts actual section items — separators, group headers,
        // unavailable rows, and notices never inflate it, and collapsing
        // a tree folder or section never undercounts the section's refs.
        count: group.count,
        expanded,
        sweep: !!group.sweep,
        tagRefresh: !!group.tagRefresh,
      };
      return expanded ? [header, ...group.buildRows()] : [header];
    });
  }
  switch (category) {
    case NavCategory.Branches:
      return refItems(locals, RowKind.Local, "Branches", refOpts);
    case NavCategory.Remotes: {
      const rows = refItems(remotes, RowKind.Remote, "Remotes", refOpts);
      return rows.length > 0 ? [{ kind: NavItemKind.AddRemote }, ...rows] : rows;
    }
    case NavCategory.Worktrees:
      return showSweep
        ? [{ kind: NavItemKind.Sweep }, ...worktreeItems(sections)]
        : worktreeItems(sections);
    case NavCategory.Tags: {
      const rows = refItems(tags, RowKind.Tag, "Tags", refOpts);
      return showTagRefresh && rows.length > 0
        ? [{ kind: NavItemKind.TagRefresh }, ...rows]
        : rows;
    }
    case NavCategory.Stashes:
      return stashItems(sections);
    default:
      return [];
  }
}
