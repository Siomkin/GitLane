// PTY event transport (GL-177): the one pair of Tauri event subscriptions that
// routes backend pty-data/pty-exit into the pane controller. Mounted once for
// the app session; the unlisten handles resolve asynchronously, so cleanup
// chains through them — no listener outlives the panes it feeds.

import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import {
  listenTyped,
  PTY_DATA,
  PTY_EXIT,
  ptyDataEventSchema,
  ptyExitEventSchema,
} from "@/lib/api";
import { useUi } from "@/store/ui";
import type { PaneController } from "./paneController";

export function usePtyEvents(controller: PaneController): boolean {
  // Listener registration crosses the Tauri IPC boundary. Do not let pane
  // reconciliation spawn a shell until both subscriptions are installed: a
  // fast shell can print its prompt and exit before either `listenTyped()` promise
  // resolves, permanently dropping that output.
  const [readyController, setReadyController] = useState<PaneController | null>(null);
  useEffect(() => {
    const unlistenData = listenTyped(PTY_DATA, ptyDataEventSchema, (payload) => {
      controller.routeData(payload.sessionId, payload.data);
    });
    const unlistenExit = listenTyped(PTY_EXIT, ptyExitEventSchema, (payload) => {
      controller.routeExit(payload.sessionId);
    });
    let active = true;
    void Promise.all([unlistenData, unlistenExit])
      .then(() => {
        if (active) setReadyController(controller);
      })
      .catch((error) => {
        // A missing listener keeps readiness false, so no PTY can start with
        // only half of its event transport installed. Surface the otherwise
        // permanently blank terminal state through the app notification UI.
        if (active) {
          useUi
            .getState()
            .showToast(t("terminal:panes.eventTransportError", { error: String(error) }), "error");
        }
      });
    return () => {
      active = false;
      void unlistenData.then((f) => f()).catch(() => {});
      void unlistenExit.then((f) => f()).catch(() => {});
    };
  }, [controller]);
  return readyController === controller;
}
