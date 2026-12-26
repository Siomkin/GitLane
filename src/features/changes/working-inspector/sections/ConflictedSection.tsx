// Unmerged paths in the working-changes inspector. With an operation the
// conflict workspace can drive, each one opens there; otherwise (`git am`,
// `bisect`, a failed detection) the list is read-only, so they never vanish.

import { useTranslation } from "react-i18next";
import { FileIcon } from "@/components/ui/FileIcon";
import { HighlightMatch } from "@/components/ui/HighlightMatch";
import type { FileChange } from "@/lib/api";
import { cn } from "@/lib/cn";
import { basename, dirname } from "@/lib/paths";
import { focusRing, type FileListView } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { ChangedFileList } from "@/features/changes/file-list";

const ResolveRow = ({ file, query }: { file: FileChange; query: string }) => {
  const { t } = useTranslation("changes");
  const resumeConflict = useUi((s) => s.resumeConflict);
  const draft = useUi((s) => s.conflictMinimized?.drafts[file.path]);
  const dir = dirname(file.path).replace(/\/$/, "");
  const saved = draft
    ? draft.total > 0
      ? t("conflicted.draftCount", { decided: draft.decided, total: draft.total })
      : t("conflicted.draft")
    : null;
  return (
    <li className="flex h-[42px] items-center gap-2.5 px-2">
      <FileIcon path={file.path} size={20} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-[17px] text-neutral-800 dark:text-neutral-100">
          <HighlightMatch text={basename(file.path)} query={query} />
        </span>
        <span className="block truncate text-[11px] leading-[14px] text-neutral-400">
          {[dir, saved].filter(Boolean).join(" · ")}
        </span>
      </span>
      <button
        type="button"
        onClick={() => resumeConflict(file.path)}
        aria-label={t("conflicted.resolveAria", { path: file.path })}
        className={cn(
          "h-7 shrink-0 rounded-md bg-[var(--accent-soft)] px-2.5 text-[12px] font-medium text-[color:var(--accent)] hover:brightness-95",
          focusRing,
        )}
      >
        {t("conflicted.resolve")}
      </button>
    </li>
  );
};

export function ConflictedSection({
  files,
  total,
  view,
  query,
}: {
  /** The conflicts the filter lets through, in display order. */
  files: FileChange[];
  total: number;
  view: FileListView;
  /** Active filter query, "" when not filtering. */
  query: string;
}) {
  const { t } = useTranslation("changes");
  const resolvable = useRepo((s) => s.operation !== null);
  const resumeConflict = useUi((s) => s.resumeConflict);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
          {t("workingInspector.conflictsHeading")} ({query ? `${files.length} / ${total}` : total})
        </span>
        {resolvable && (
          <button
            type="button"
            onClick={() => resumeConflict()}
            className="text-xs font-medium text-[color:var(--accent)] hover:underline"
          >
            {t("conflicted.openResolver")}
          </button>
        )}
      </div>
      {!resolvable && (
        <div className="mb-1.5 px-2 text-[12px] text-neutral-400">{t("workingInspector.conflictsHelp")}</div>
      )}
      {files.length === 0 ? (
        <div className="px-2 py-1 text-[13px] text-neutral-400">{t("fileList.noFilterMatch")}</div>
      ) : resolvable ? (
        <ul>
          {files.map((file) => (
            <ResolveRow key={file.path} file={file} query={query} />
          ))}
        </ul>
      ) : (
        <ChangedFileList
          files={files}
          view={view}
          compact={false}
          activePath={null}
          onSelect={() => {}}
          forceExpanded={query !== ""}
          highlight={query}
        />
      )}
    </div>
  );
}
