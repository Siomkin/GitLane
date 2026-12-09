import { useEffect, useMemo, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useKeyedState } from "@/hooks/useKeyedState";
import { SearchIcon } from "@/components/ui/icons";
import { useRepo } from "@/store/repo";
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
      className="flex-none rounded bg-black/[0.06] px-[7px] py-0.5 text-[10px] font-bold tracking-[0.03em] text-neutral-500 dark:bg-white/10"
    >
      {t("repoFiles.partialBadge")}
    </span>
  );
}

/** Right-panel Files tab: the repository file tree with a path filter. Rows
 * open a read-only view of the file in the center pane. */
export function FilesPanel() {
  const { t } = useTranslation("changes");
  const repoPath = useRepo((s) => s.summary?.path);
  const repoFiles = useRepo((s) => s.repoFiles);
  const loadRepoFiles = useRepo((s) => s.loadRepoFiles);
  const requestOpenRepoFile = useRepo((s) => s.requestOpenRepoFile);
  const openMenu = useUi((s) => s.openMenu);
  const openPath = useRepo((s) => s.fileView?.path ?? null);

  const openFileMenu = (e: MouseEvent, path: string) => {
    e.preventDefault();
    openMenu({
      kind: MenuKind.File,
      state: { kind: FileMenuKind.RepoFile, x: e.clientX, y: e.clientY, path },
    });
  };

  // The panel survives a repo switch in place — keyed on the repo, so the
  // previous repo's expansion state and filter (meaningless against the new
  // tree) drop in the same render.
  const [query, setQuery] = useKeyedState(repoPath, "");
  const [expanded, setExpanded] = useKeyedState<Record<string, boolean>>(repoPath, NO_EXPANDED);

  // First activation loads the listing; afterwards `refresh` keeps it fresh.
  useEffect(() => {
    if (repoPath && !repoFiles) void loadRepoFiles();
  }, [repoPath, repoFiles, loadRepoFiles]);

  const files = repoFiles?.files ?? EMPTY_FILES;
  const tree = useMemo(() => buildFileTree(files), [files]);
  const filtering = query.trim() !== "";
  const matches = useMemo(() => filterFiles(files, query), [files, query]);
  const rows = useMemo(
    () => (filtering ? [] : flattenFileTree(tree, expanded)),
    [filtering, tree, expanded],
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
        {repoFiles?.truncated && <PartialListingBadge />}
      </div>

      <div className="min-h-0 flex-1 overflow-auto py-1">
        {repoFiles?.error ? (
          <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
            <p className="text-[12.5px] text-neutral-500 dark:text-neutral-400">{t("repoFiles.listError")}</p>
            <p className="max-w-full truncate text-[11.5px] text-neutral-400">{repoFiles.error}</p>
            <button
              type="button"
              onClick={() => void loadRepoFiles()}
              className="mt-1 h-7 rounded-lg bg-[color:var(--accent)] px-3 text-[11.5px] font-semibold text-white hover:brightness-110"
            >
              {t("repoFiles.retry")}
            </button>
          </div>
        ) : !repoFiles || (repoFiles.loading && files.length === 0) ? (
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
                  active={path === openPath}
                  onOpen={() => requestOpenRepoFile(path)}
                  onContextMenu={(e) => openFileMenu(e, path)}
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
                active={row.path === openPath}
                onOpen={() => requestOpenRepoFile(row.path)}
                onContextMenu={(e) => openFileMenu(e, row.path)}
              />
            ),
          )
        )}
      </div>
    </div>
  );
}
