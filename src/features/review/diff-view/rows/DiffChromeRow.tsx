// The rows of a diff that aren't code: hidden-context folds, `@@` hunk headers
// and whole-file run labels. Identical in every diff layout.

import { useTranslation } from "react-i18next";
import type { DiffHunk } from "@/lib/api";
import { ContextFoldRow } from "@/features/review/context-expand/ContextFoldRow";
import type {
  ContextGap,
  ExpandDirection,
  UnifiedDisplayRow,
} from "@/features/review/context-expand/contextExpand";
import { hunkBody, type HunkActionApi } from "@/features/review/hunkActions";
import { DiffRunHeader } from "./DiffRunHeader";
import { HunkCardHeader, type HunkStage } from "./HunkCardHeader";

type ChromeRow = Extract<UnifiedDisplayRow, { kind: "fold" | "header" | "run-header" }>;

export function DiffChromeRow({
  row,
  hunks,
  current,
  focusLabel,
  onExpand,
  staging,
}: {
  row: ChromeRow;
  hunks: DiffHunk[];
  /** Difference navigation is on this header or run. */
  current: boolean;
  /** Position text for the current hunk, when the caller counts something other
   * than hunks. */
  focusLabel?: string;
  onExpand: (gap: ContextGap, direction: ExpandDirection) => void;
  /** Hunk staging; leave out for a read-only diff. */
  staging?: { action: HunkActionApi; mode: HunkStage["mode"]; disabledReason: string | null } | null;
}) {
  const { t } = useTranslation("review");
  if (row.kind === "fold") {
    return (
      <ContextFoldRow
        gap={row.gap}
        expansion={row.expansion}
        loading={row.loading}
        unavailable={row.unavailable}
        onExpand={onExpand}
      />
    );
  }
  if (row.kind === "run-header") return <DiffRunHeader run={row} current={current} />;
  const discard = staging?.action.onDiscard;
  return (
    <HunkCardHeader
      header={row.header}
      add={row.add}
      del={row.del}
      position={
        current ? (focusLabel ?? t("diff.hunkPosition", { current: row.hunkIndex + 1, total: hunks.length })) : null
      }
      stage={
        staging
          ? {
              mode: staging.mode,
              onClick: () => staging.action.onApply(row.hunkIndex, row.header, hunkBody(hunks[row.hunkIndex])),
              onDiscard: discard && (() => discard(row.hunkIndex, row.header, hunkBody(hunks[row.hunkIndex]))),
              disabledReason: staging.disabledReason,
            }
          : null
      }
    />
  );
}
