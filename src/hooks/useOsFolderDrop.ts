// OS-level folder drops onto the window (issue #717): the Tauri drag-drop
// listener and the open / focus / confirm-to-init executor.
//
// `dragDropEnabled: true` (tauri.conf.json) is what makes Finder/Explorer
// drops visible here; the branch drag was migrated off HTML5 dnd for exactly
// this (see hooks/branchPointerDrag). While a drag hovers the window the hook
// reports `true` so App can raise the full-window drop highlight; on drop it
// probes every path (probe_dropped_paths), then walks the decisions:
// repositories open (already-open roots focus their tab), plain folders ask
// one confirm each before `git init` in place (declining stops the queue —
// the user said no to initializing here, so later folders stay untouched),
// and files are ignored with a light toast.

import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { UnlistenFn } from "@tauri-apps/api/event";
// eslint-disable-next-line no-restricted-imports -- feature hook owning the folder-drop open/init flow (architecture-rules-react.md §1)
import { api } from "@/lib/api";
import { resolveText, localized } from "@/lib/i18n";
import { repoLabel } from "@/lib/paths";
import { decideFolderDrops, ignoredFileCount, type FolderDropDecision } from "@/lib/folderDrop";
import { isTauri } from "@/lib/platform";
import { useRepo } from "@/store/repo";
// The drop flow is a user-initiated exit into another repository: it owes the
// dirty-draft guard like every other UI open (see store/guardedExits).
import { loadRepoGuarded } from "@/store/guardedExits";
import { useUi } from "@/store/ui";

/** Probe + decide + execute one window drop. Exported for tests: the Tauri
 * listener itself can't fire in happy-dom. */
export const handleDroppedPaths = async (paths: string[]): Promise<void> => {
  if (paths.length === 0) return;
  let probes;
  try {
    probes = await api.probeDroppedPaths(paths);
  } catch (e) {
    useUi.getState().showToast(e, "error");
    return;
  }
  const decisions = decideFolderDrops(probes, useRepo.getState().openPaths);
  // Repositories first, strictly sequentially: `loadRepo` guards a superseded
  // open by standing down, so parallel loads could drop tabs. An already-open
  // root just focuses its tab (publishRepoSwitch keeps the strip as-is).
  for (const decision of decisions) {
    if (decision.action === "open" || decision.action === "focus") {
      await loadRepoGuarded(decision.path);
    }
  }
  await runInitConfirms(decisions.filter((d) => d.action === "init-confirm"));
  const files = ignoredFileCount(decisions);
  if (files > 0) {
    useUi
      .getState()
      .showToast(resolveText(localized("onboarding:folderDrop.filesSkippedToast", { count: files })), "ok");
  }
};

/** One confirm per not-a-repository folder, sequentially; the first decline
 * abandons the rest of the queue (and the files toast still reports skipped
 * files — initializing is orthogonal to them). */
const runInitConfirms = async (queue: FolderDropDecision[]): Promise<void> => {
  for (const decision of queue) {
    if (decision.action !== "init-confirm") continue;
    if (!(await requestInitConfirm(decision.path))) return;
    try {
      // initRepoInPlace resolves with the canonical repo path from its
      // post-init open probe — open exactly that (a folder pick would land
      // on the same canonical path).
      const root = await api.initRepoInPlace(decision.path);
      await loadRepoGuarded(root);
    } catch (e) {
      // The folder may have become a repository while the dialog was up, or
      // the init may genuinely fail — either way the error toast answers it.
      useUi.getState().showToast(e, "error");
      return;
    }
  }
};

/** The "initialize in place?" modal. Resolves true only on an explicit
 * confirm; dismissing the dialog (Cancel button, Escape, backdrop) resolves
 * false. ConfirmDialog closes *before* it invokes `onConfirm`, so the
 * dismissal probe defers one microtask — by then a real confirm has already
 * settled the promise and the probe finds it settled. */
const requestInitConfirm = (path: string): Promise<boolean> =>
  new Promise((resolve) => {
    const name = repoLabel(path);
    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(value);
    };
    const unsubscribe = useUi.subscribe((state, prev) => {
      if (prev.confirm === null || state.confirm !== null) return;
      // The confirm dialog just closed. If `onConfirm` doesn't win the same
      // tick, it was a dismissal.
      queueMicrotask(() => settle(false));
    });
    useUi.getState().requestConfirm({
      title: localized("onboarding:folderDrop.initConfirmTitle"),
      message: localized("onboarding:folderDrop.initConfirmMessage", { name }),
      confirmLabel: localized("onboarding:folderDrop.initConfirmAction"),
      onConfirm: () => settle(true),
    });
  });

/** Track the native drag's presence over the window (for the drop highlight)
 * and process what was dropped. No-op outside Tauri (tests, plain vite). */
export const useOsFolderDrop = (): boolean => {
  const [dragActive, setDragActive] = useState(false);
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: UnlistenFn | null = null;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setDragActive(true);
          return;
        }
        // 'drop' / 'leave': the highlight comes down either way; a drop runs
        // the decisions, a leave just cleans up.
        setDragActive(false);
        if (event.payload.type === "drop") void handleDroppedPaths(event.payload.paths);
      })
      .then((u) => {
        if (disposed) u();
        else unlisten = u;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  return dragActive;
};
