import { type MouseEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange } from "@/lib/api";
import { summarizeFiles } from "@/lib/changeSummary";
import { selectFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, MenuKind } from "@/store/ui";
import { ChangeTypeCounts } from "@/features/changes/ChangeTypeCounts";
import { canRestoreCommittedFile } from "@/features/changes/committedFileMenu";
import { ChangedFileList, FileViewToggle } from "@/features/changes/file-list";
import { SelectionViewToggle } from "./SelectionViewToggle";
import { rangeDisclosure, rangeDisplay } from "./rangeSelection";

/** Inspector for the range view of a multi-commit selection (issue #692): the
 * **accumulated** diff between the picked endpoints — `base..head`, every
 * commit in between contributing, selected or not. The same semantics as the
 * right-click "Compare with…", embedded in the right panel; the toggle flips to
 * the merged ("union") net diff of just the picks, and the swap button flips
 * the display direction without touching the selection. The file list and
 * per-file diffs reuse the compare data layer (`compare_refs` /
 * `compare_file_diff`) behind the same file-list interaction as the other
 * inspectors. */
export function RangeSelectionInspector({ base, head }: { base: string; head: string }) {
  const { t } = useTranslation("changes");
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

  // The range's file list is presentation-local: it follows the route's
  // base/head (so a swap re-reads it) and dies with the view. Per-file diffs
  // still go through the store's `selectFile` → `fileDiffForRoute`.
  const [files, setFiles] = useState<FileChange[]>([]);
  const [spanned, setSpanned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchRangeFiles(base, head)
      .then((result) => {
        if (cancelled || !result) return;
        setFiles(result.files);
        setSpanned(result.ahead);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setLoading(false);
        setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [fetchRangeFiles, base, head]);

  const { left, right } = rangeDisplay(graph, selectedCommits, base, head);
  const leftShort = left?.shortId ?? base.slice(0, 7);
  const rightShort = right?.shortId ?? head.slice(0, 7);
  const { count: spannedCount, extra } = rangeDisclosure(spanned, selectedCommits.length);
  const activePath = selectedFile?.source === "commit" ? selectedFile.path : null;

  const reviewAll = () => {
    compareRange(
      base,
      head,
      t("rangeSelection.reviewTitle", { count: files.length, base: leftShort, head: rightShort }),
    );
  };
  // Restoring takes the file's content at `head` — the newest endpoint, the
  // same tip the merged view restores from. Probed per file so a path the tip
  // doesn't own (deleted inside the range) offers no Restore verb.
  const onContextMenu = async (path: string, e: MouseEvent) => {
    e.preventDefault();
    // Read coordinates before the await — React reuses the synthetic event.
    const { clientX: x, clientY: y } = e;
    const file = files.find((entry) => entry.path === path);
    const canRestore =
      canRestoreCommittedFile(file, head) &&
      (await commitPathIsRestorable(head, path).catch(() => false));
    openMenu({ kind: MenuKind.File, state: {
      kind: FileMenuKind.Committed,
      x,
      y,
      path,
      ...(canRestore ? { restore: { commitOid: head } } : {}),
    } });
  };
  const onDirContextMenu = (dirPath: string, e: MouseEvent) => {
    e.preventDefault();
    openMenu({ kind: MenuKind.File, state: { kind: FileMenuKind.Directory, x: e.clientX, y: e.clientY, path: dirPath, working: false } });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto pb-5 pt-1.5">
      <div className="px-2">
        <div className="flex justify-end">
          <SelectionViewToggle />
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate font-mono text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {leftShort}…{rightShort}
          </h1>
          <button
            type="button"
            title={t("rangeSelection.swapDirection")}
            aria-label={t("rangeSelection.swapDirection")}
            onClick={swapRangeDirection}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-neutral-400 hover:bg-black/[0.05] hover:text-neutral-600 dark:hover:bg-white/[0.06] dark:hover:text-neutral-300"
          >
            {/* The compare view's swap idiom (up/down arrows). */}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-4 w-4">
              <path d="m7 16 4 4 4-4M11 20V8M17 8 13 4 9 8M13 4v12" />
            </svg>
          </button>
        </div>
        {(left || right) && (
          <p className="mt-0.5 truncate text-xs text-neutral-400" title={`${left?.summary ?? ""} → ${right?.summary ?? ""}`}>
            {left?.summary} → {right?.summary}
          </p>
        )}
        <p className="mt-0.5 text-xs text-neutral-400">
          {extra > 0
            ? t("rangeSelection.viewingRangeExtra", { count: spannedCount, extra })
            : t("rangeSelection.viewingRange", { count: spannedCount })}
        </p>
      </div>

      <div className="mx-2 h-px bg-black/5 dark:bg-white/5" />

      <div className="flex items-center justify-between px-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("commitInspector.changedFiles")}
          {files.length > 0 ? ` (${files.length})` : ""}
        </span>
        {files.length > 0 && (
          <button type="button"
            className="text-xs font-medium text-[color:var(--accent)] hover:underline"
            onClick={reviewAll}
          >
            {t("commitInspector.reviewAll")}
          </button>
        )}
      </div>

      <div className="flex items-center justify-between px-2">
        {files.length > 0 && (
          <>
            <ChangeTypeCounts summary={summarizeFiles(files)} />
            <FileViewToggle view={view} onChange={setView} />
          </>
        )}
      </div>

      {error ? (
        <p className="px-2 text-[13px] text-rose-500">{error}</p>
      ) : loading ? (
        <p className="px-2 text-[13px] text-neutral-400">{t("rangeSelection.loading")}</p>
      ) : files.length === 0 ? (
        <p className="px-2 text-[13px] text-neutral-400">{t("rangeSelection.empty")}</p>
      ) : (
        <ChangedFileList
          files={files}
          view={view}
          activePath={activePath}
          onSelect={(path) => void selectFileGuarded(path, "commit")}
          onContextMenu={onContextMenu}
          onDirContextMenu={onDirContextMenu}
        />
      )}
    </div>
  );
}
