// What a pending repository open is doing, in words (tab-open-progress): one
// helper so the tab tooltip and the workspace overlay never disagree.

import type { RemoteSessionEvent } from "@/lib/api";
import { t } from "@/lib/i18n";

/**
 * `name` is the tab's display name; `host` the SSH host (or saved connection
 * name) for a remote repository, null for a local one; `session` that host's
 * latest session event, if any.
 */
export function openingLabel(
  name: string,
  host: string | null,
  session?: Pick<RemoteSessionEvent, "state" | "progress">,
): string {
  if (host && session?.state === "connecting") return t("errors:opening.connecting", { host });
  if (host && session?.state === "installing") {
    const progress = session.progress;
    return progress
      ? t("errors:opening.installingProgress", {
          stage: progress.stage,
          percent: Math.round(progress.percent),
        })
      : t("errors:opening.installing", { host });
  }
  // A session that still reads `connected` may be waiting out a connection that
  // died during sleep, so a remote open always names its host.
  return host
    ? t("errors:opening.openingRemote", { name, host })
    : t("errors:opening.openingLocal", { name });
}
