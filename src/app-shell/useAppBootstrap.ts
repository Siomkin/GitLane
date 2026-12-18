import { useEffect } from "react";

import { useRepoWatcher } from "@/hooks/useRepoWatcher";
import {
  listenTyped,
  OPEN_CLI_LAUNCHER_SETTINGS,
  OPEN_PATHS_REQUESTED,
  openCliLauncherSettingsEventSchema,
  openPathsRequestedEventSchema,
} from "@/lib/api";
import { isTauri } from "@/lib/platform";
import { useAccounts } from "@/store/accounts";
import { useExternalEditors } from "@/store/externalEditors";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useUpdates } from "@/store/updates";
import { useCloseGuard } from "./useCloseGuard";

/** App-launch wiring, mounted once from the root: reopen the last active
 * repository, load `gh` accounts and non-GitHub forge CLI auth, run the quiet
 * daily update check, and keep the repo in sync with on-disk changes
 * (focus/visibility + the backend `repo-changed` filesystem event, debounced —
 * see useRepoWatcher). */
export const useAppBootstrap = () => {
  const loadAccounts = useAccounts((state) => state.loadAccounts);
  const loadForgeAuth = useAccounts((state) => state.loadForgeAuth);
  const restoreSession = useRepo((state) => state.restoreSession);
  const refresh = useRepo((state) => state.refresh);

  useEffect(() => {
    void loadAccounts();
    void loadForgeAuth();
    if (!isTauri) {
      void restoreSession();
      return;
    }

    // Subscribe to warm OS open-path requests *before* `restoreSession` drains
    // `take_launch_paths` (which latches `frontend_ready = true`), so no event
    // can slip through the cold-to-warm handoff window.
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    void listenTyped(OPEN_PATHS_REQUESTED, openPathsRequestedEventSchema, (event) => {
      void useRepo.getState().openExternalPaths(event.paths);
    })
      .then((off) => {
        if (cancelled) {
          off();
          return;
        }
        unlisten = off;
        void restoreSession();
      })
      .catch(() => {
        if (!cancelled) void restoreSession();
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [loadAccounts, loadForgeAuth, restoreSession]);

  // Quiet update check on launch — populates the version and lights the
  // titlebar indicator if a newer build exists (the once-a-day/toggle policy
  // lives in the store). Gated on isTauri so `bun run dev` (plain browser)
  // doesn't show a bogus state.
  useEffect(() => {
    if (!isTauri) return;
    void useUpdates.getState().checkOnLaunch();
    void useExternalEditors.getState().load();

    let cancelled = false;
    let unlistenCliSettings: (() => void) | undefined;
    void listenTyped(
      OPEN_CLI_LAUNCHER_SETTINGS,
      openCliLauncherSettingsEventSchema,
      () => {
        useUi.getState().openCliLauncherSettings();
      },
    )
      .then((off) => {
        if (cancelled) {
          off();
        } else {
          unlistenCliSettings = off;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlistenCliSettings?.();
    };
  }, []);

  useRepoWatcher(refresh);
  useCloseGuard();
};
