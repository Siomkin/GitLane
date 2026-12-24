import { useCallback, useEffect, useRef } from "react";
import type { MeasureFileBody } from "./useStackedDiffs";

/** The virtual list's viewport callback: loads only the files in the window (plus
 * the file hunk navigation is waiting for), so a 200-file review doesn't fetch
 * everything at once. `loadFiles` must be idempotent and change with the cache. */
export function useVisibleFileRequests(
  loadFiles: (paths: string[], measureFileBody?: MeasureFileBody) => void,
  pendingPath: string | null,
) {
  const lastViewportRef = useRef<{ paths: string[]; measureFileBody?: MeasureFileBody } | null>(null);

  const requestVisibleFiles = useCallback(
    (paths: string[], measureFileBody?: MeasureFileBody) => {
      lastViewportRef.current = { paths, measureFileBody };
      loadFiles(pendingPath && !paths.includes(pendingPath) ? [pendingPath, ...paths] : paths, measureFileBody);
    },
    [loadFiles, pendingPath],
  );

  // The virtualizer only calls back on viewport changes, but a diff can settle
  // long after the scroll that requested it, and a hunk-navigation target can
  // change without one. Replay the last window then, so the cache cap covers
  // late arrivals too.
  useEffect(() => {
    const last = lastViewportRef.current;
    if (last) requestVisibleFiles(last.paths, last.measureFileBody);
  }, [requestVisibleFiles]);

  return requestVisibleFiles;
}
