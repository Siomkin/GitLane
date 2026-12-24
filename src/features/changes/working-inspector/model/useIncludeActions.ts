import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { FileChange, WorkingChanges } from "@/lib/api";
import { fileWriteGuard, findGuardedFile } from "@/lib/advancedRepoState";
import { useRepo } from "@/store/repo";
import { fileViewHoldsDraft } from "@/store/fileViewState";
import type { FileRowAction } from "@/features/changes/file-list";
import {
  includeRowsByPath,
  includeTarget,
  rollupState,
  rowFiles,
  type IncludeRow,
} from "@/features/review/working-rows/includeList";
import { ChangeSource, type WorkingChangeSource } from "@/store/repo/types";

/** Shared tri-state checkbox actions, dual-side write guards, dirty-draft
 * blocking, and source resolution for single-row working-change lists
 * (`IncludeFileSection` and `TrackedFileSection`). */
export function useIncludeActions(rows: IncludeRow[], changes: WorkingChanges) {
  const { t } = useTranslation("changes");
  const blocked = useRepo(
    (state) => state.fileView?.surface === "diff" && fileViewHoldsDraft(state.fileView),
  );
  const stagePaths = useRepo((state) => state.stagePaths);
  const unstagePaths = useRepo((state) => state.unstagePaths);

  const byPath = useMemo(() => includeRowsByPath(rows), [rows]);
  // Both sides of a partly staged file count toward its guard.
  const changesByPath = useMemo(() => {
    const map = new Map<string, FileChange[]>();
    for (const f of [...changes.unstaged, ...changes.staged]) {
      const existing = map.get(f.path);
      if (existing) existing.push(f);
      else map.set(f.path, [f]);
    }
    return map;
  }, [changes]);
  const files = useMemo(() => rowFiles(rows), [rows]);
  const allPaths = useMemo(() => rows.map((r) => r.path), [rows]);

  const toggle = useCallback(
    (paths: string[]) => {
      if (blocked) return;
      const target = includeTarget(byPath, paths);
      if (target.paths.length === 0) return;
      void (target.action === "stage" ? stagePaths : unstagePaths)(target.paths);
    },
    [blocked, byPath, stagePaths, unstagePaths],
  );

  const guardFor = useCallback(
    (paths: string[]) =>
      blocked
        ? t("repoFiles.unsavedChanges")
        : fileWriteGuard(
            findGuardedFile(
              paths.flatMap((p) => changesByPath.get(p) ?? []),
              changes,
            ),
            changes,
          ),
    [blocked, changes, changesByPath, t],
  );

  const sectionRollup = rollupState(byPath, allPaths);
  const sectionDisabledReason = guardFor(allPaths);
  const toggleAll = useCallback(() => toggle(allPaths), [toggle, allPaths]);
  const isStagedOnly = useCallback(
    (path: string) => byPath.get(path)?.source === ChangeSource.Staged,
    [byPath],
  );
  const sourceFor = useCallback(
    (path: string): WorkingChangeSource => (isStagedOnly(path) ? ChangeSource.Staged : ChangeSource.Unstaged),
    [isStagedOnly],
  );
  const rowAction = useCallback(
    (file: FileChange): FileRowAction => {
      const checked = byPath.get(file.path)?.checked ?? false;
      return {
        tone: checked === true ? "unstage" : "stage",
        checked,
        onAction: () => toggle([file.path]),
        disabledReason: guardFor([file.path]),
      };
    },
    [byPath, toggle, guardFor],
  );
  const dirAction = useCallback(
    (paths: string[]): FileRowAction => {
      const checked = rollupState(byPath, paths);
      return {
        tone: checked === true ? "unstage" : "stage",
        checked,
        onAction: () => toggle(paths),
        disabledReason: guardFor(paths),
      };
    },
    [byPath, toggle, guardFor],
  );

  return {
    files,
    sectionRollup,
    sectionDisabledReason,
    toggleAll,
    isStagedOnly,
    sourceFor,
    rowAction,
    dirAction,
  };
}
