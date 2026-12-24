import { type MouseEvent, useEffect, useRef } from "react";
import type { FileChange } from "@/lib/api";
import { useRepo } from "@/store/repo";
import { useUi, FileMenuKind, MenuKind } from "@/store/ui";
import { canRestoreCommittedFile } from "./committedFileMenu";

/** Context menus for the changed files of a multi-commit selection. Such a list
 * can show a path its restore commit doesn't own, so each file is probed before
 * the menu offers Restore. `scope` identifies the selection on screen: a probe
 * that settles after it (or the repo) changed opens nothing. */
export function useCommittedFileMenu(files: FileChange[], restoreOid: string | undefined, scope: string) {
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const commitPathIsRestorable = useRepo((s) => s.commitPathIsRestorable);
  const openMenu = useUi((s) => s.openMenu);

  const key = `${repoPath}\0${restoreOid}\0${scope}`;
  const liveKey = useRef<string | null>(null);
  useEffect(() => {
    liveKey.current = key;
    return () => {
      liveKey.current = null;
    };
  }, [key]);

  const onContextMenu = async (path: string, e: MouseEvent) => {
    e.preventDefault();
    const { clientX: x, clientY: y } = e;
    const file = files.find((entry) => entry.path === path);
    const canRestore =
      !!restoreOid &&
      canRestoreCommittedFile(file, restoreOid) &&
      (await commitPathIsRestorable(restoreOid, path).catch(() => false));
    if (liveKey.current !== key) return;
    openMenu({
      kind: MenuKind.File,
      state: {
        kind: FileMenuKind.Committed,
        x,
        y,
        path,
        ...(canRestore ? { restore: { commitOid: restoreOid } } : {}),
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

  return { onContextMenu, onDirContextMenu };
}
