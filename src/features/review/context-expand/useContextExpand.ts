// Stateful hook for stepped context expansion in `Changes` mode. Lazily loads
// the file's text on the first expand click (via `readBinaryBlob` for worktree
// and ODB blobs, or `selectionDiffFile(..., wholeFile: true)` for composed
// non-contiguous selections), caches lines per diff identity, rejects stale
// responses across refreshes, and preserves scroll anchoring when expanding upward.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
// eslint-disable-next-line no-restricted-imports -- local disposable blob/diff read for expanding hidden diff context lines (same preview boundary as useMarkdownText, architecture-rules-react.md §1)
import { api, type DiffWhitespace, type FileDiff } from "@/lib/api";
import { decodeBase64Text } from "@/features/review/markdown-preview/preview";
import {
  computeGaps,
  expandGap,
  remainingGap,
  type ContextGap,
  type ExpandDirection,
  type GapExpansion,
} from "./contextExpand";
import { ChangeSource } from "@/store/repo/types";

/** Hard cap matching markdown preview (2 MiB) so context expansion never blocks the webview. */
const MAX_CONTEXT_TEXT_BYTES = 2 * 1024 * 1024;

export type ContextSource =
  | ChangeSource
  | { kind: "selection"; commits: readonly string[]; whitespace: DiffWhitespace };

function splitFileLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function sourceKey(source?: ContextSource): string {
  if (!source) return "";
  if (typeof source === "string") return source;
  return `selection:${source.whitespace}:${source.commits.join(",")}`;
}

function extractNewSideLines(diff: FileDiff): string[] | null {
  if (!diff.wholeFile || diff.hunks.length === 0) return null;
  const lines: string[] = [];
  for (const hunk of diff.hunks) {
    for (const line of hunk.lines) {
      if (line.newNo != null && line.newNo >= 1) {
        lines[line.newNo - 1] = line.content;
      }
    }
  }
  return lines;
}

export function useContextExpand({
  file,
  enabled,
  repoPath,
  source,
  scrollRef,
  rowHeight,
}: {
  file: FileDiff;
  enabled: boolean;
  repoPath: string | null;
  source?: ContextSource;
  scrollRef: RefObject<HTMLDivElement | null>;
  rowHeight: number;
}) {
  const isComposedSelection =
    typeof source === "object" && source.kind === "selection" && !file.newOid && source.commits.length > 0;

  const canRead =
    enabled &&
    !!repoPath &&
    !file.binary &&
    !file.wholeFile &&
    file.status !== "D" &&
    file.status !== "U" &&
    file.hunks.length > 0 &&
    (source === ChangeSource.Unstaged || !!file.newOid || isComposedSelection);

  const fileKey = `${repoPath ?? ""}\u0000${sourceKey(source)}\u0000${file.path}\u0000${file.newOid ?? ""}\u0000${file.hunks.length}\u0000${file.hunks[0]?.header ?? ""}\u0000${file.newLineCount ?? ""}`;

  const [state, setState] = useState<{
    key: string;
    expansions: Record<string, GapExpansion>;
    fileLines: string[] | null;
    loadingGapId: string | null;
    unavailable: boolean;
  }>({ key: fileKey, expansions: {}, fileLines: null, loadingGapId: null, unavailable: false });

  const active =
    state.key === fileKey
      ? state
      : { key: fileKey, expansions: {}, fileLines: null, loadingGapId: null, unavailable: false };
  const pendingScrollDeltaRef = useRef<number>(0);
  const activeKeyRef = useRef<string>(fileKey);
  const requestIdRef = useRef<number>(0);
  const inFlightKeyRef = useRef<string | null>(null);
  const queuedExpandsRef = useRef<Array<{ gap: ContextGap; direction: ExpandDirection }>>([]);

  // Invalidate any in-flight context read whenever the diff identity changes.
  useEffect(() => {
    activeKeyRef.current = fileKey;
    requestIdRef.current += 1;
    inFlightKeyRef.current = null;
    queuedExpandsRef.current = [];
    pendingScrollDeltaRef.current = 0;
  }, [fileKey]);

  useLayoutEffect(() => {
    const delta = pendingScrollDeltaRef.current;
    if (delta !== 0 && scrollRef.current) {
      scrollRef.current.scrollTop += delta;
      pendingScrollDeltaRef.current = 0;
    }
  });

  // Never emit a trailing gap on a truncated diff: omitted lines after the last
  // rendered hunk may contain actual changes rather than unchanged context.
  const totalNewLines = file.truncated ? null : (active.fileLines?.length ?? file.newLineCount ?? null);
  const gaps = useMemo(
    () => (canRead ? computeGaps(file.hunks, totalNewLines, { allowTrailing: !file.truncated }) : []),
    [canRead, file.hunks, totalNewLines, file.truncated],
  );

  const applyExpansions = useCallback(
    (
      reqKey: string,
      actions: ReadonlyArray<{ gap: ContextGap; direction: ExpandDirection }>,
      lines: string[],
    ) => {
      if (activeKeyRef.current !== reqKey || actions.length === 0) return;
      setState((prev) => {
        if (activeKeyRef.current !== reqKey) return prev;
        const base =
          prev.key === reqKey
            ? prev
            : { key: reqKey, expansions: {}, fileLines: lines, loadingGapId: null, unavailable: false };
        const nextExpansions = { ...base.expansions };
        for (const { gap, direction } of actions) {
          const before = remainingGap(gap, nextExpansions[gap.id]);
          const next = expandGap(gap, nextExpansions[gap.id], direction);
          const after = remainingGap(gap, next);
          // When expanding upward ("↑ Show 20"), lines are inserted above the
          // following hunk; shift scrollTop by the inserted height so the hunk stays anchored.
          if (direction === "up") {
            const addedRows = (after.fromBottom - before.fromBottom) - (after.remaining === 0 ? 1 : 0);
            if (addedRows > 0) pendingScrollDeltaRef.current += addedRows * rowHeight;
          }
          nextExpansions[gap.id] = next;
        }
        return {
          key: reqKey,
          fileLines: lines,
          loadingGapId: null,
          unavailable: false,
          expansions: nextExpansions,
        };
      });
    },
    [rowHeight],
  );

  const onExpand = useCallback(
    (gap: ContextGap, direction: ExpandDirection) => {
      if (!canRead || !repoPath || active.unavailable) return;
      const reqKey = fileKey;
      if (active.fileLines) {
        applyExpansions(reqKey, [{ gap, direction }], active.fileLines);
        return;
      }
      queuedExpandsRef.current.push({ gap, direction });
      if (inFlightKeyRef.current === reqKey) return;

      inFlightKeyRef.current = reqKey;
      const reqId = ++requestIdRef.current;
      const isCurrent = () => activeKeyRef.current === reqKey && requestIdRef.current === reqId;
      setState((prev) => ({
        ...(prev.key === reqKey ? prev : { key: reqKey, expansions: {}, fileLines: null, unavailable: false }),
        loadingGapId: gap.id,
      }));

      const loadLines: Promise<string[] | null> = isComposedSelection
        ? api
            .selectionDiffFile(repoPath, [...source.commits], file.path, false, source.whitespace, true)
            .then(extractNewSideLines)
        : api
            .readBinaryBlob(
              repoPath,
              source === ChangeSource.Unstaged ? { file: file.path } : { oid: file.newOid },
              MAX_CONTEXT_TEXT_BYTES,
            )
            .then((blob) => (blob.base64 == null ? null : splitFileLines(decodeBase64Text(blob.base64))));

      void loadLines
        .then((lines) => {
          if (!isCurrent()) return;
          inFlightKeyRef.current = null;
          const queued = queuedExpandsRef.current.splice(0);
          if (!lines) {
            setState((prev) =>
              prev.key === reqKey ? { ...prev, loadingGapId: null, unavailable: true } : prev,
            );
            return;
          }
          applyExpansions(reqKey, queued, lines);
        })
        .catch(() => {
          if (!isCurrent()) return;
          inFlightKeyRef.current = null;
          queuedExpandsRef.current = [];
          setState((prev) =>
            prev.key === reqKey ? { ...prev, loadingGapId: null, unavailable: true } : prev,
          );
        });
    },
    [
      canRead,
      repoPath,
      active.unavailable,
      active.fileLines,
      applyExpansions,
      fileKey,
      isComposedSelection,
      source,
      file.path,
      file.newOid,
    ],
  );

  return {
    gaps,
    expansions: active.expansions,
    fileLines: active.fileLines,
    loadingGapId: active.loadingGapId,
    unavailable: active.unavailable,
    onExpand,
  };
}
