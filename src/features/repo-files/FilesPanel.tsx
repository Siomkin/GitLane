import { useEffect, useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useCenterView } from "@/hooks/useCenterView";
import { useKeyedState } from "@/hooks/useKeyedState";
import { SearchIcon } from "@/components/ui/icons";
import { activeRepoFilePath } from "@/store/centerView";
import { toggleRepoFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { COMMIT_DIFF_ROUTE, commitDiffRouteFromRepo } from "@/store/selection";
import { useUi, FileMenuKind, MenuKind } from "@/store/ui";
import { Skeleton } from "@/components/ui/Skeleton";
import { buildFileTree, filterFiles, flattenFileTree } from "./tree";
import { DirRow, FileRow } from "./rows";

/** How many filter matches render before the "+N more" footer — an unbounded
 * match list (e.g. a one-letter query in a huge repo) would stall the panel. */
const MAX_FILTER_MATCHES = 300;
const EMPTY_FILES: string[] = [];
const NO_EXPANDED: Record<string, boolean> = {};

/** Backend-owned truncation, surfaced so the tree is never silently a prefix.
 * The panel's own filter runs over the listed paths, so it inherits the cut;
 * the history search's path field goes through `suggestTreePaths`, which walks
 * the whole worktree and is unaffected. */
function PartialListingBadge() {
  const { t } = useTranslation("changes");
  return (
    <span
      title={t("repoFiles.partialTitle")}
      className="flex-none rounded bg-black/[0.06] px-[7px] py-0.5 text-[10px] font-bold tracking-[0.03em] text-neutral-500 dark:bg-white/10 dark:text-neutral-400"
    >
      {t("repoFiles.partialBadge")}
    </span>
  );
}

/** Where the listing stands: the worktree right now, or a commit as it was.
 * A passive label, not a control — the tree itself carries the context
 * (issue #714), and the tooltip spells it out. */
function ContextBadge({ label, title }: { label: string; title: string }) {
  return (
    <span
      title={title}
      className="flex-none max-w-[8rem] truncate rounded bg-black/[0.06] px-[7px] py-0.5 text-[10px] font-bold tracking-[0.03em] text-neutral-500 dark:bg-white/10 dark:text-neutral-400"
    >
      {label}
    </span>
  );
}

/** Right-panel Files tab: the repository file tree with a path filter. Rows
 * open a read-only view of the file in the center pane. The listing follows
 * the graph selection (issue #714): a single selected commit shows that
 * commit's full tree (read-only history), everything else — WIP, multi-select,
 * nothing selected — shows the worktree. */
export function FilesPanel() {
  const { t } = useTranslation("changes");
  const repoPath = useRepo((s) => s.summary?.path);
  const wipSelected = useRepo((s) => s.wipSelected);
  const selectedCommit = useRepo((s) => s.selectedCommit);
  const selectedCommits = useRepo((s) => s.selectedCommits);
  const selectionDiff = useRepo((s) => s.selectionDiff);
  const repoFiles = useRepo((s) => s.repoFiles);
  const commitTreeFiles = useRepo((s) => s.commitTreeFiles);
  const loadRepoFiles = useRepo((s) => s.loadRepoFiles);
  const loadCommitTreeFiles = useRepo((s) => s.loadCommitTreeFiles);
  const centerView = useCenterView();
  const changesActive = useUi((s) => s.leftTab === "changes");
  const openMenu = useUi((s) => s.openMenu);
  const openPath = useRepo((s) => s.fileView?.path ?? null);
  const openOid = useRepo((s) => s.fileView?.oid ?? null);

  // Same derived route the inspector tabs read (including the left-sidebar
  // Changes override in RightPanel) — so the Files tab and the Details tab
  // cannot disagree about whether the workspace or a commit is showing.
  const route = commitDiffRouteFromRepo({
    wipSelected,
    selectedCommit,
    selectedCommits,
    selectionDiff,
  });
  const commitOid =
    !changesActive && route.kind === COMMIT_DIFF_ROUTE.Commit ? route.oid : null;

  const openFileMenu = (e: MouseEvent, path: string) => {
    e.preventDefault();
    openMenu({
      kind: MenuKind.File,
      state: { kind: FileMenuKind.RepoFile, x: e.clientX, y: e.clientY, path },
    });
  };

  // The panel survives a repo switch in place — keyed on the repo, so the
  // previous repo's expansion state and filter (meaningless against the new
  // tree) drop in the same render. Selection changes within a repo keep them:
  // commits of one repo share most of their directory shape.
  const [query, setQuery] = useKeyedState(repoPath, "");
  const [expanded, setExpanded] = useKeyedState<Record<string, boolean>>(repoPath, NO_EXPANDED);

  // First workspace activation loads the listing; afterwards `refresh` keeps it
  // fresh. Skip while viewing a commit tree so opening the Files tab on a
  // historical commit doesn't trigger an unnecessary worktree status scan or
  // arm watcher refreshes for `repoFiles`.
  useEffect(() => {
    if (repoPath && !commitOid && !repoFiles) void loadRepoFiles();
  }, [repoPath, commitOid, repoFiles, loadRepoFiles]);

  // The commit tree loads per selection; the slice's own oid says whether the
  // visible rows belong to this commit, so a slow load never flashes the
  // previous commit's tree (an oid mismatch reads as not-yet-loaded).
  useEffect(() => {
    if (repoPath && commitOid && commitTreeFiles?.oid !== commitOid) {
      void loadCommitTreeFiles(commitOid);
    }
  }, [repoPath, commitOid, commitTreeFiles, loadCommitTreeFiles]);

  // A commit's tree is immutable — no watcher refresh; only selection or retry
  // re-reads it. The worktree listing keeps its existing refresh behavior.
  const listing = commitOid
    ? commitTreeFiles?.oid === commitOid
      ? commitTreeFiles
      : null
    : repoFiles;
  const files = listing?.files ?? EMPTY_FILES;
  const tree = useMemo(() => buildFileTree(files), [files]);
  const filtering = query.trim() !== "";
  const matches = useMemo(() => filterFiles(files, query), [files, query]);
  const rows = useMemo(
    () => (filtering ? [] : flattenFileTree(tree, expanded)),
    [filtering, tree, expanded],
  );

  // The context menu's affordances (external editors, reveal) act on the
  // worktree leaf — they don't exist for a historical blob, so commit-view
  // rows carry no context menu.
  const onRowContextMenu = commitOid ? undefined : openFileMenu;
  const openRow = (path: string) => void toggleRepoFileGuarded(path, commitOid);
  // The open-row highlight only applies when the standalone file viewer owns
  // the center pane and matches the active listing (worktree or commit oid).
  const activePath = activeRepoFilePath(
    centerView,
    openPath ? { path: openPath, oid: openOid } : null,
    commitOid,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-black/5 p-2 dark:border-white/5">
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-black/[0.05] px-2.5 focus-within:ring-1 focus-within:ring-[color:var(--accent)] dark:bg-white/[0.06]">
          <SearchIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("repoFiles.filterPlaceholder")}
            aria-label={t("repoFiles.filterAria")}
            className="w-full bg-transparent text-[12.5px] text-neutral-800 outline-none placeholder:text-neutral-400 dark:text-neutral-100"
          />
        </label>
        {commitOid ? (
          <ContextBadge
            label={commitOid.slice(0, 7)}
            title={t("repoFiles.commitBadgeTitle", { oid: commitOid.slice(0, 7) })}
          />
        ) : (
          <ContextBadge label={t("repoFiles.workspaceBadge")} title={t("repoFiles.workspaceBadgeTitle")} />
        )}
        {listing?.truncated && <PartialListingBadge />}
      </div>

      <div className="min-h-0 flex-1 overflow-auto py-1">
        {listing?.error ? (
          <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
            <p className="text-[12.5px] text-neutral-500 dark:text-neutral-400">{t("repoFiles.listError")}</p>
            <p className="max-w-full truncate text-[11.5px] text-neutral-400">{listing.error}</p>
            <button
              type="button"
              onClick={() => (commitOid ? void loadCommitTreeFiles(commitOid) : void loadRepoFiles())}
              className="mt-1 h-7 rounded-lg bg-[color:var(--accent)] px-3 text-[11.5px] font-semibold text-white hover:brightness-110"
            >
              {t("repoFiles.retry")}
            </button>
          </div>
        ) : !listing || (listing.loading && files.length === 0) ? (
          <div className="space-y-1 p-2.5">
            {Array.from({ length: 12 }).map((_, i) => (
              <Skeleton key={i} className="h-[22px]" />
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="grid h-full place-content-center px-6 text-center text-[12.5px] text-neutral-400">
            {t("repoFiles.emptyRepo")}
          </div>
        ) : filtering ? (
          matches.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12.5px] text-neutral-400">
              {t("repoFiles.noMatch", { query: query.trim() })}
            </div>
          ) : (
            <>
              {matches.slice(0, MAX_FILTER_MATCHES).map((path) => (
                <FileRow
                  key={path}
                  path={path}
                  depth={0}
                  fullPath
                  active={path === activePath}
                  onOpen={() => openRow(path)}
                  onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, path) : undefined}
                />
              ))}
              {matches.length > MAX_FILTER_MATCHES && (
                <p className="px-3 py-2 text-[11.5px] text-neutral-400">
                  {t("repoFiles.moreMatches", { count: matches.length - MAX_FILTER_MATCHES })}
                </p>
              )}
            </>
          )
        ) : (
          rows.map((row) =>
            row.kind === "dir" ? (
              <DirRow
                key={row.key}
                label={row.label}
                depth={row.depth}
                expanded={row.expanded}
                onToggle={() =>
                  setExpanded((prev) => ({ ...prev, [row.key]: !prev[row.key] }))
                }
              />
            ) : (
              <FileRow
                key={row.key}
                path={row.path}
                depth={row.depth}
                active={row.path === activePath}
                onOpen={() => openRow(row.path)}
                onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, row.path) : undefined}
              />
            ),
          )
        )}
      </div>
    </div>
  );
}
