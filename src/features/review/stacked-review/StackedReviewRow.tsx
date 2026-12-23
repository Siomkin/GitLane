import { useTranslation } from "react-i18next";
import { BinaryDiff } from "@/features/review/diff-view/BinaryDiff";
import { languageForPath } from "@/lib/highlight";
import { DiffTruncatedNotice, UnifiedLine } from "@/features/review/diff-view/DiffBody";
import { HunkCardHeader } from "@/features/review/diff-view/rows/HunkCardHeader";
import type { LineCommentsController } from "@/features/review/comments";
import { StackedFileHeader } from "./StackedFileHeader";
import type { StackedReviewRow as Row } from "./stackedReviewRows";

export function StackedReviewRow({
  row,
  selectedPath,
  controllerFor,
  onToggle,
  onShowFull,
}: {
  row: Row;
  selectedPath: string | null;
  controllerFor: (file: string) => LineCommentsController;
  onToggle: (path: string) => void;
  onShowFull: (path: string) => void;
}) {
  const { t } = useTranslation("review");
  switch (row.kind) {
    case "file-header":
      return (
        <StackedFileHeader
          file={row.file}
          open={row.open}
          active={selectedPath === row.file.path}
          onToggle={() => onToggle(row.file.path)}
        />
      );
    case "hunk":
      return <HunkCardHeader header={row.row.header} add={row.row.add} del={row.row.del} />;
    case "line": {
      const controller = controllerFor(row.file.path);
      return (
        <UnifiedLine
          line={row.row.line}
          lang={languageForPath(row.file.path)}
          comments={controller.rowFor(row.row.seq)}
          controller={controller}
        />
      );
    }
    case "binary":
      return <BinaryDiff diff={row.diff} />;
    case "truncated":
      return <DiffTruncatedNotice onShowFull={() => onShowFull(row.file.path)} />;
    case "loading":
      return <RowMessage>{t("stacked.loadingDiff")}</RowMessage>;
    case "placeholder":
      return (
        <div style={{ height: row.size }}>
          <RowMessage>{t("stacked.loadingDiff")}</RowMessage>
        </div>
      );
    case "message":
      return <RowMessage>{row.message}</RowMessage>;
  }
}

function RowMessage({ children }: { children: string }) {
  return (
    <div className="border-b border-black/5 bg-white px-4 py-3 text-xs text-neutral-400 dark:border-white/5 dark:bg-neutral-800">
      {children}
    </div>
  );
}
