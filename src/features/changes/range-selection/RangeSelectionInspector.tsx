import { type MouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange } from "@/lib/api";
import { summarizeFiles } from "@/lib/changeSummary";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useCenterView } from "@/hooks/useCenterView";
import { SwapArrowsIcon } from "@/components/ui/icons";
import { activeCommittedFilePath } from "@/store/centerView";
import { toggleCommitFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, MenuKind } from "@/store/ui";
import { ChangeTypeCounts } from "@/features/changes/ChangeTypeCounts";
import { canRestoreCommittedFile } from "@/features/changes/committedFileMenu";
import { ChangedFileList } from "@/features/changes/file-list";
import { WorkingDisplayPopover } from "@/features/changes/WorkingDisplayPopover";
import { sortForView } from "@/features/changes/workingChangesModel";
import { SelectionViewToggle } from "./SelectionViewToggle";
import { rangeDisclosure, rangeDisplay, selectedCommitsInRange } from "./rangeSelection";

/** Inspector for the range view of a multi-commit selection (issue #692): the
 * **accumulated** diff between the picked endpoints — `base..head`, every
 * commit in between contributing, selected or not. The toggle flips to the
 * merged ("union") net diff of just the picks, and the swap button flips the
 * display direction without touching the selection. The file list and per-file
 * diffs reuse the compare data layer (`compare_refs` / `compare_file_diff`)
 * behind the same file-list interaction as the other inspectors. */
export function RangeSelectionInspector({ base, head }: { base: string; head: string }) {
  const { t } = useTranslation("changes");
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const graph = useRepo((s) => s.graph);
  const selectedCommits = useRepo((s) => s.selectedCommits);
  const selectedFile = useRepo((s) => s.selectedFile);
  const swapRangeDirection = useRepo((s) => s.swapRangeDirection);
  const fetchRangeFiles = useRepo((s) => s.fetchRangeFiles);
  const compareRange = useRepo((s) => s.compareRange);
  const commitPathIsRestorable = useRepo((s) => s.commitPathIsRestorable);
  const openMenu = useUi((s) => s.openMenu);
  const view = useUi((s) => s.fileListView);
  const setView = useUi((s) => s.setFileListView);
  const sort = useUi((s) => s.fileListSort);
  const setSort = useUi((s) => s.setFileListSort);

  const { swapped, left, right } = rangeDisplay(graph, selectedCommits, base, head);
  const leftShort = left?.shortId ?? base.slice(0, 7);
  const rightShort = right?.shortId ?? head.slice(0, 7);

  // The range's file list is presentation-local: it follows the route's
  // base/head (so a swap re-reads it) and dies with the view. Per-file diffs
  // still go through the store's `selectFile` → `fileDiffForRoute`.
  const [files, setFiles] = useState<FileChange[]>([]);
  const [spanned, setSpanned] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeRouteRef = useRef({ repoPath, base, head, mounted: true });
  activeRouteRef.current = { repoPath, base, head, mounted: true };

  useEffect(() => {
    activeRouteRef.current.mounted = true;
    return () => {
      activeRouteRef.current.mounted = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setFiles([]);
    setSpanned(null);
    fetchRangeFiles(base, head)
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setLoading(false);
          return;
        }
        setFiles(result.files);
        // Symmetric difference cardinality (`ahead + behind`): equals `ahead`
        // for natural ancestry ranges, `behind` when swapped, and covers both
        // sides for divergent branches.
        setSpanned(result.ahead + result.behind);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setFiles([]);
        setSpanned(null);
        setLoading(false);
        setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [fetchRangeFiles, repoPath, base, head]);

  const disclosure =
    spanned !== null
      ? rangeDisclosure(spanned, selectedCommitsInRange(graph, selectedCommits, base, head))
      : null;
  const centerView = useCenterView();
  const activePath = activeCommittedFilePath(centerView, selectedFile);
  const cursorPath = selectedFile?.source === "commit" ? selectedFile.path : null;
  const displayFiles = useMemo(() => sortForView(files, view, sort), [files, view, sort]);

  const reviewAll = () => {
    compareRange(
      base,
      head,
      t("rangeSelection.reviewTitle", { count: files.length, base: leftShort, head: rightShort }),
    );
  };
  // Restoring takes the file's content at `head` — the target side of the
  // displayed range (the newest pick in natural order, or the reversed target
  // when swapped). Probed per file so a path that tree doesn't own offers no
  // Restore verb.
  const onContextMenu = async (path: string, e: MouseEvent) => {
    e.preventDefault();
    // Read coordinates before the await — React reuses the synthetic event.
    const { clientX: x, clientY: y } = e;
    const expected = { repoPath, base, head };
    const file = files.find((entry) => entry.path === path);
    const canRestore =
      canRestoreCommittedFile(file, head) &&
      (await commitPathIsRestorable(head, path).catch(() => false));
    const cur = activeRouteRef.current;
    if (!cur.mounted || cur.repoPath !== expected.repoPath || cur.base !== expected.base || cur.head !== expected.head) {
      return;
    }
    openMenu({
      kind: MenuKind.File,
      state: {
        kind: FileMenuKind.Committed,
        x,
        y,
        path,
        ...(canRestore ? { restore: { commitOid: head } } : {}),
      },
    });
  };
  const onDirContextMenu = (dirPath: string, e: MouseEvent) => {
    e.preventDefault();
    openMenu({
      kind: MenuKind.File,
      state: { kind: FileMenuKind.Directory, x: e.clientX, y: e.clientY, path: dirPath, working: false },
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto pb-5 pt-2">
      <div className="px-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <div className="flex min-w-0 items-center gap-1">
            <h1 className="min-w-0 truncate font-mono text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
              {leftShort}…{rightShort}
            </h1>
            <button
              type="button"
              title={t("rangeSelection.swapDirection")}
              aria-label={t("rangeSelection.swapDirection")}
              aria-pressed={swapped}
              onClick={swapRangeDirection}
              className={cn(
                "grid h-6 w-6 shrink-0 place-items-center rounded-md",
                focusRing,
                swapped
                  ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                  : "text-neutral-400 hover:bg-black/[0.05] hover:text-neutral-600 dark:hover:bg-white/[0.06] dark:hover:text-neutral-300",
              )}
            >
              <SwapArrowsIcon className="h-4 w-4" />
            </button>
          </div>
          <SelectionViewToggle />
        </div>
        {(left || right) && (
          <p className="mt-1 truncate text-xs text-neutral-400" title={`${left?.summary ?? ""} → ${right?.summary ?? ""}`}>
            {left?.summary} → {right?.summary}
          </p>
        )}
        {disclosure && !loading && !error && (
          <p className="mt-0.5 text-xs text-neutral-400">
            {disclosure.extra > 0
              ? t("rangeSelection.viewingRangeExtra", { count: disclosure.count, extra: disclosure.extra })
              : t("rangeSelection.viewingRange", { count: disclosure.count })}
          </p>
        )}
      </div>

      <div className="mx-2 h-px bg-black/5 dark:bg-white/5" />

      <div className="flex items-center justify-between px-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("commitInspector.changedFiles")}
          {files.length > 0 ? ` (${files.length})` : ""}
        </span>
        {files.length > 0 && (
          <button
            type="button"
            className={cn("rounded text-xs font-medium text-[color:var(--accent)] hover:underline", focusRing)}
            onClick={reviewAll}
          >
            {t("commitInspector.reviewAll")}
          </button>
        )}
      </div>

      {files.length > 0 && (
        <div className="flex items-center justify-between px-2">
          <ChangeTypeCounts summary={summarizeFiles(files)} />
          <WorkingDisplayPopover
            view={view}
            sort={sort}
            onViewChange={setView}
            onSortChange={setSort}
          />
        </div>
      )}

      {error ? (
        <p className="px-2 text-[13px] text-rose-500">{error}</p>
      ) : loading ? (
        <p className="px-2 text-[13px] text-neutral-400">{t("rangeSelection.loading")}</p>
      ) : files.length === 0 ? (
        <p className="px-2 text-[13px] text-neutral-400">{t("rangeSelection.empty")}</p>
      ) : (
        <ChangedFileList
          files={displayFiles}
          view={view}
          activePath={activePath}
          cursorPath={cursorPath}
          onSelect={(path) => void toggleCommitFileGuarded(path)}
          onContextMenu={onContextMenu}
          onDirContextMenu={onDirContextMenu}
        />
      )}
    </div>
  );
}
