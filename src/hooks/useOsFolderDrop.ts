// OS-level folder drops onto the window (issue #717): the Tauri drag-drop
// listener and the open / focus / confirm-to-init executor.
//
// `dragDropEnabled: true` (tauri.conf.json) is what makes Finder/Explorer
// drops visible here; the branch drag was migrated off HTML5 dnd for exactly
// this (see hooks/branchPointerDrag). While a drag hovers the window the hook
// reports `true` so FolderDropLayer can raise the full-window drop highlight;
// on drop it probes every path (probe_dropped_paths), then walks the
// decisions: repositories open (already-open roots focus their tab), plain
// folders ask one confirm each before `git init` in place (declining stops the
// queue — the user said no to initializing here, so later folders stay
// untouched), and files are ignored with a light info toast.

import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { UnlistenFn } from "@tauri-apps/api/event";
// eslint-disable-next-line no-restricted-imports -- feature hook owning the folder-drop open/init flow (architecture-rules-react.md §1)
import { api, toCommandError } from "@/lib/api";
import { resolveText, localized } from "@/lib/i18n";
import { repoLabel } from "@/lib/paths";
import { decideFolderDrops, ignoredFileCount, type FolderDropDecision } from "@/lib/folderDrop";
import { isTauri } from "@/lib/platform";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { openIntent } from "@/store/repoRequests";
// The drop flow is a user-initiated exit into another repository: it owes the
// dirty-draft guard like every other UI open (see store/guardedExits).
import { loadRepoGuarded } from "@/store/guardedExits";
import { overlayOpenDialogs, useUi, type ConfirmRequest } from "@/store/ui";

/** Whether a blocking modal (`DIALOG_LAYER` z-[60..80]) currently owns the
 * window — dropping while Settings, ConfirmDialog, etc. are open must not
 * clobber them or show an overlay trapped behind their backdrop. Onboarding
 * overlay is intentionally excluded so users can drop onto the Welcome view. */
const hasBlockingModal = () => {
  const s = useUi.getState();
  return (
    overlayOpenDialogs(s) ||
    s.settingsOpen ||
    s.repoSettingsOpen ||
    s.createBranchOpen ||
    s.createPrOpen ||
    s.recoveryOpen ||
    s.agentMessageOpen
  );
};

/** Only one drop batch runs at a time so a second drop while an init confirm
 * is open cannot interleave or overwrite the active dialog. */
let dropInFlight = false;

/** Open a dropped repository, standing down before phase-2 publication (and
 * its `onRepoSwitched()` dialog reset) if a blocking modal took ownership
 * while `open_repo` was in flight. Returns `false` if a newer navigation or
 * blocking modal superseded this open so the caller can stop the drop batch. */
const openDroppedRepo = async (path: string): Promise<boolean> => {
  const opening = loadRepoGuarded(path, { canPublish: () => !hasBlockingModal() });
  // `loadRepo` claims its `openIntent` token synchronously before its first
  // await; capturing the current token here lets us detect a competing tab
  // switch that supersedes this open while `open_repo` is in flight.
  const openToken = openIntent.current();
  await opening;
  return openIntent.isCurrent(openToken) && !hasBlockingModal();
};

/** Probe + decide + execute one window drop. Exported for tests: the Tauri
 * listener itself can't fire in happy-dom. */
export const handleDroppedPaths = async (paths: string[]): Promise<void> => {
  if (paths.length === 0 || dropInFlight || hasBlockingModal()) return;
  dropInFlight = true;
  try {
    const probeIntent = openIntent.current();
    let probes;
    try {
      probes = await api.probeDroppedPaths(paths);
    } catch (e) {
      if (openIntent.isCurrent(probeIntent)) {
        useUi.getState().showToast(e, "error");
      }
      return;
    }
    // Re-check after the async filesystem probe: a user tab switch or blocking
    // modal opened while `probeDroppedPaths` was in flight supersedes this drop
    // (matching `openLaunchPaths`).
    if (!openIntent.isCurrent(probeIntent) || hasBlockingModal()) return;
    const decisions = decideFolderDrops(probes, useRepo.getState().openPaths);
    // Repositories first, strictly sequentially: `loadRepo` guards a superseded
    // open by standing down, so parallel loads could drop tabs. An already-open
    // root just focuses its tab (publishRepoSwitch keeps the strip as-is).
    // If a newer navigation or blocking modal takes ownership, stop immediately
    // so neither subsequent repos nor init prompts take focus back.
    let interrupted = false;
    for (const decision of decisions) {
      if (decision.action === "open" || decision.action === "focus") {
        if (hasBlockingModal()) {
          interrupted = true;
          break;
        }
        if (!(await openDroppedRepo(decision.path))) {
          interrupted = true;
          break;
        }
      }
    }
    if (!interrupted) {
      await runInitConfirms(decisions.filter((d) => d.action === "init-confirm"));
    }
    const files = ignoredFileCount(decisions);
    if (files > 0) {
      useNotifications.getState().notify({
        kind: "info",
        title: resolveText(localized("onboarding:folderDrop.filesSkippedToast", { count: files })),
      });
    }
  } finally {
    dropInFlight = false;
  }
};

/** One confirm per not-a-repository folder, sequentially; the first decline
 * abandons the rest of the queue (and the files toast still reports skipped
 * files — initializing is orthogonal to them). */
const runInitConfirms = async (queue: FolderDropDecision[]): Promise<void> => {
  for (const decision of queue) {
    if (decision.action !== "init-confirm") continue;
    // Guard before every prompt so a modal opened while a prior init or repo
    // load was pending is never clobbered.
    if (hasBlockingModal()) return;
    const confirmIntent = openIntent.current();
    if (!(await requestInitConfirm(decision.path))) return;
    if (!openIntent.isCurrent(confirmIntent) || hasBlockingModal()) return;
    try {
      // initRepoInPlace resolves with the canonical repo path from its
      // post-init open probe — open exactly that (a folder pick would land
      // on the same canonical path). `preserveExistingGit: true` enforces the
      // same `.git` guard at write time so a dangling linked-worktree pointer
      // can never be deleted behind the user's back.
      const root = await api.initRepoInPlace(decision.path, { preserveExistingGit: true });
      if (!openIntent.isCurrent(confirmIntent) || hasBlockingModal()) return;
      if (!(await openDroppedRepo(root))) return;
    } catch (e) {
      // The folder may have become a repository while the confirm dialog was
      // open (another tool ran `git init`). Open it cleanly instead of toasting
      // an error, matching `initMissingRepo`'s recovery path.
      if (toCommandError(e).code === "alreadyARepository") {
        if (!openIntent.isCurrent(confirmIntent) || hasBlockingModal()) return;
        if (!(await openDroppedRepo(decision.path))) return;
        continue;
      }
      useUi.getState().showToast(e, "error");
      return;
    }
  }
};

/** The "initialize in place?" modal. Resolves true only on an explicit
 * confirm; dismissing the dialog (Cancel button, Escape, backdrop) or having
 * it replaced by another confirm resolves false. ConfirmDialog closes *before*
 * it invokes `onConfirm`, so the dismissal probe defers one microtask — by
 * then a real confirm has already settled the promise and the probe finds it
 * settled. */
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
    const req: ConfirmRequest = {
      title: localized("onboarding:folderDrop.initConfirmTitle"),
      message: localized("onboarding:folderDrop.initConfirmMessage", { name }),
      icon: "worktree",
      facts: [
        {
          label: localized("onboarding:folderDrop.initConfirmFolderLabel"),
          value: path,
          kind: "path",
        },
      ],
      confirmLabel: localized("onboarding:folderDrop.initConfirmAction"),
      onConfirm: () => {
        if (useUi.getState().confirm === req) useUi.getState().closeConfirm();
        settle(true);
      },
    };
    const unsubscribe = useUi.subscribe((state) => {
      // Identity check rather than `state.confirm === null`: if another
      // confirm replaces `req` directly, settle false instead of leaking the
      // promise and subscriber forever.
      if (state.confirm === req) return;
      queueMicrotask(() => settle(false));
    });
    useUi.getState().requestConfirm(req);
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
          setDragActive(!dropInFlight && !hasBlockingModal());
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
