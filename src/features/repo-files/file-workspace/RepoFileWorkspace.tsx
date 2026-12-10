import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileIcon } from "@/components/ui/FileIcon";
import { WarningIcon } from "@/components/ui/icons";
import { useWorkspaceEscape } from "@/hooks/useWorkspaceEscape";
import { languageForPath } from "@/lib/highlight";
import { useRepo } from "@/store/repo";
import { fileViewEditBlockedReason, isFileViewDirty, isFileViewEditable } from "@/store/fileViewState";
import { formatBytes } from "@/lib/binaryFile";
import { splitLinesCapped, utf8Bytes } from "@/features/repo-files/format";
import { computeLineChangesText, FILE_VIEW_MAX_LINES } from "./lineChanges";
import { FileEditor } from "./FileEditor";
import { FilePreview } from "./FilePreview";
import { Skeleton } from "@/components/ui/Skeleton";
import { FileSourceView } from "./FileSourceView";
import { FileViewHeader } from "./FileViewHeader";
import { FileViewMode, hasPreview } from "./mode";

/** Center pane: one repository file opened from the Files tab — read-only source
 * by default (GL-211), with per-language highlighting, a Markdown preview, and
 * in-app editing (GL-212). */
export function RepoFileWorkspace() {
  const { t } = useTranslation("changes");
  const fileView = useRepo((s) => s.fileView);
  const openRepoFile = useRepo((s) => s.openRepoFile);
  const closeRepoFile = useRepo((s) => s.closeRepoFile);
  const beginFileEdit = useRepo((s) => s.beginFileEdit);
  const updateFileDraft = useRepo((s) => s.updateFileDraft);
  const revertFileEdit = useRepo((s) => s.revertFileEdit);
  const endFileEdit = useRepo((s) => s.endFileEdit);
  const saveFileEdit = useRepo((s) => s.saveFileEdit);
  const guardedDiscard = useRepo((s) => s.guardDirtyFileView);

  const path = fileView?.path ?? "";
  const editing = !!fileView?.edit;
  const dirty = isFileViewDirty(fileView);
  const repoPath = useRepo((state) => state.summary?.path ?? null);
  const editable = isFileViewEditable(fileView, repoPath);
  const showPreview = !!fileView && hasPreview(path);

  // Esc closes a read-only file view (returning to the diff or graph behind it),
  // standing down while editing so Esc never drops an edit session.
  useWorkspaceEscape(() => guardedDiscard(closeRepoFile), !!fileView && !editing);

  // Per-file view mode without an effect: the stored mode only applies while the
  // same path is open, so switching files falls back to Source automatically.
  const [view, setView] = useState<{ path: string; mode: FileViewMode }>({ path: "", mode: FileViewMode.Source });
  const mode = view.path === path ? view.mode : FileViewMode.Source;
  const setMode = (m: FileViewMode) => setView({ path, mode: m });
  // Editing always shows Source; Preview only exists for previewable files.
  const effectiveMode = editing || !showPreview ? FileViewMode.Source : mode;

  const lang = useMemo(() => languageForPath(path), [path]);

  // Split only the head that renders (the read-only source view).
  const { lines: shownLines, total: totalLines } = useMemo(
    () => splitLinesCapped(fileView?.content?.text ?? "", FILE_VIEW_MAX_LINES),
    [fileView?.content?.text],
  );

  // Uncommitted changes for the read-only Source view: the on-disk text vs the
  // committed baseline (the editor computes its own from the live draft instead).
  const baseline = fileView?.baseline ?? null;
  const sourceText = fileView?.content?.text ?? "";
  // Counts lines before splitting, so a newline-dense file over the cap doesn't
  // allocate the line arrays just to be rejected.
  const sourceChanges = useMemo(
    () => (baseline == null ? null : computeLineChangesText(baseline, sourceText)),
    [baseline, sourceText],
  );

  if (!fileView) return null;
  const content = fileView.content;

  return (
    <section
      aria-label={t("repoFiles.fileAria", { path: fileView.path })}
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800"
    >
      <FileViewHeader
        path={fileView.path}
        totalLines={content && !content.binary && content.text != null ? totalLines : null}
        size={content && !content.binary && content.text != null ? content.size : null}
        commitContext={fileView.oid ? fileView.oid.slice(0, 7) : null}
        showPreview={showPreview && content?.text != null}
        mode={mode}
        onMode={setMode}
        editable={editable}
        editBlockedReason={fileViewEditBlockedReason(fileView, repoPath)}
        editing={editing}
        dirty={dirty}
        saving={!!fileView.edit?.saving}
        onEdit={() => {
          setMode(FileViewMode.Source);
          beginFileEdit();
        }}
        onDoneEdit={() => guardedDiscard(endFileEdit)}
        onSave={() => void saveFileEdit()}
        onRevert={revertFileEdit}
        onClose={() => guardedDiscard(closeRepoFile)}
      />

      {!editing && effectiveMode === FileViewMode.Source && content?.truncated && content.text != null && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-amber-500/15 bg-amber-500/[0.08] px-3 text-[12px] text-amber-700 dark:text-amber-300">
          <WarningIcon className="h-3.5 w-3.5 shrink-0" />
          {t("repoFiles.largeFileTruncated", {
            shown: formatBytes(utf8Bytes(content.text)),
            total: formatBytes(content.size),
          })}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {fileView.loading ? (
          <div className="space-y-1 p-3">
            {Array.from({ length: 16 }).map((_, i) => (
              <Skeleton key={i} className="h-[18px]" />
            ))}
          </div>
        ) : fileView.error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-neutral-400">
            <p className="text-[13px] font-medium text-neutral-600 dark:text-neutral-300">{t("repoFiles.readError")}</p>
            <p className="max-w-full truncate text-[12px]">{fileView.error}</p>
            <button
              type="button"
              onClick={() => void openRepoFile(fileView.path, undefined, fileView.oid ?? undefined)}
              className="mt-1 h-8 rounded-lg bg-[color:var(--accent)] px-3.5 text-[12px] font-semibold text-white hover:brightness-110"
            >
              {t("repoFiles.retry")}
            </button>
          </div>
        ) : content?.binary ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center text-neutral-400">
            <FileIcon path={fileView.path} size={36} />
            <p className="text-[13px] font-medium text-neutral-600 dark:text-neutral-300">{t("repoFiles.binaryNoPreview")}</p>
            <p className="font-mono text-[12px]">{formatBytes(content.size)}</p>
          </div>
        ) : content?.truncated && content.text == null ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center text-neutral-400">
            <FileIcon path={fileView.path} size={36} />
            <p className="text-[13px] font-medium text-neutral-600 dark:text-neutral-300">{t("repoFiles.largeFileNoPreview")}</p>
            <p className="font-mono text-[12px]">{formatBytes(content.size)}</p>
          </div>
        ) : editing && fileView.edit ? (
          <FileEditor
            draft={fileView.edit.draft}
            dirty={dirty}
            saving={fileView.edit.saving}
            error={fileView.edit.error}
            lang={lang}
            baseline={fileView.baseline ?? null}
            onChange={updateFileDraft}
            onSave={() => void saveFileEdit()}
          />
        ) : effectiveMode === FileViewMode.Preview ? (
          <FilePreview text={content?.text ?? ""} />
        ) : (
          <FileSourceView
            shownLines={shownLines}
            totalLines={totalLines}
            maxRenderLines={FILE_VIEW_MAX_LINES}
            lang={lang}
            changes={sourceChanges}
          />
        )}
      </div>
    </section>
  );
}
