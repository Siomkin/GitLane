import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { revealCommitGuarded as revealCommit } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { Skeleton } from "@/components/ui/Skeleton";
import { CommitSummaryCard } from "./file-history/CommitSummaryCard";
import { ErrorState } from "@/features/review/ErrorState";
import { InspectorAction } from "./file-history/InspectorAction";
import { oidColor, shortAge } from "./inspect";

/** Blame mode: line attribution (grouped by commit run) + a line inspector. */
export function BlameView() {
  const { t } = useTranslation("review");
  const history = useRepo((s) => s.fileHistory);
  const selectBlameLine = useRepo((s) => s.selectBlameLine);
  const loadFileBlame = useRepo((s) => s.loadFileBlame);

  const rows = useMemo(() => {
    const lines = history?.blame?.lines ?? [];
    let prev: string | null = null;
    return lines.map((line) => {
      const first = line.oid !== prev;
      prev = line.oid;
      return { line, first };
    });
  }, [history?.blame?.lines]);

  const selectedLine = useMemo(
    () => history?.blame?.lines.find((l) => l.oid === history.blameSelectedOid) ?? null,
    [history?.blame?.lines, history?.blameSelectedOid],
  );

  if (!history) return null;
  const blame = history.blame;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {blame?.truncated && (
          <div className="flex h-9 shrink-0 items-center gap-2 border-b border-amber-500/15 bg-amber-500/[0.08] px-3 text-[12px] text-amber-700 dark:text-amber-300">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-3.5 w-3.5 shrink-0">
              <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            </svg>
            {t("blame.largeFileTruncated", { count: blame.lines.length })}
            <span className="ml-auto font-mono text-[11px]">{t("blame.capped")}</span>
          </div>
        )}
        <div className="flex-1 overflow-auto">
          {history.blameLoading ? (
            <div className="space-y-1 p-2.5">
              {Array.from({ length: 14 }).map((_, i) => (
                <Skeleton key={i} className="h-[20px]" />
              ))}
            </div>
          ) : history.blameError ? (
            <ErrorState
              title={t("blame.loadErrorTitle")}
              message={history.blameError}
              onRetry={() =>
                void loadFileBlame(
                  history.blameRevision ?? history.selectedOid,
                  history.blamePath ?? history.selectedPath,
                )
              }
            />
          ) : blame?.binary ? (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center text-neutral-400">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" className="h-9 w-9">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="m21 15-5-5L5 21" />
              </svg>
              <p className="text-[13px] font-medium text-neutral-600 dark:text-neutral-300">
                {t("blame.binaryUnavailable")}
              </p>
              <p className="font-mono text-[12px]">{history.path}</p>
            </div>
          ) : !blame || blame.lines.length === 0 ? (
            <div className="grid h-full place-content-center text-sm text-neutral-400">{t("blame.empty")}</div>
          ) : (
            rows.map(({ line, first }) => {
              const selected = line.oid !== "" && line.oid === history.blameSelectedOid;
              return (
                <div
                  key={line.lineNo}
                  // Click-only by design: nearly every blame line carries an oid,
                  // so making each a tab stop would flood the tab order in a large
                  // (non-virtualised) blame. Keyboard selection here needs a
                  // roving-tabindex / arrow-navigation design — tracked as a
                  // follow-up; react-doctor's static-element warning is accepted.
                  onClick={() => line.oid && selectBlameLine(line.oid)}
                  style={{ borderColor: line.oid ? oidColor(line.oid) : "transparent" }}
                  className={
                    "flex min-h-[22px] cursor-default items-stretch border-l-[3px] leading-[22px] " +
                    (selected
                      ? "bg-[var(--accent-soft)]"
                      : "hover:bg-black/[0.025] dark:hover:bg-white/[0.03]")
                  }
                >
                  <div className="flex w-[244px] shrink-0 items-center gap-2 self-center overflow-hidden px-2.5">
                    {first && (
                      <>
                        <span className="w-[56px] shrink-0 font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
                          {line.shortOid}
                        </span>
                        <span className="flex-1 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                          {line.authorName}
                        </span>
                        <span className="shrink-0 text-[11px] text-neutral-400">{shortAge(line.timestamp)}</span>
                      </>
                    )}
                  </div>
                  <span className="w-[46px] shrink-0 select-none self-center pr-3 text-right font-mono text-[11px] text-neutral-300 dark:text-neutral-600">
                    {line.lineNo}
                  </span>
                  <span className="codeln min-w-0 flex-1 self-center whitespace-pre pl-3 pr-4 font-mono text-[12.5px] text-neutral-700 dark:text-neutral-300">
                    {line.content || " "}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* blame inspector */}
      <div className="flex w-[300px] shrink-0 flex-col overflow-auto border-l border-black/5 dark:border-white/5">
        {selectedLine ? (
          <div className="space-y-3.5 p-4">
            <CommitSummaryCard commit={selectedLine} />
            <div className="h-px bg-black/5 dark:bg-white/5" />
            <div className="space-y-1.5">
              <InspectorAction onClick={() => void revealCommit(selectedLine.oid)} label={t("blame.openCommit")}>
                <circle cx="12" cy="12" r="3" />
                <path d="M3 12h6M15 12h6" />
              </InspectorAction>
              <InspectorAction
                onClick={() => void loadFileBlame(`${selectedLine.oid}^`, selectedLine.originalPath)}
                label={t("blame.blamePrevious")}
              >
                <path d="M12 8v4l3 2" />
                <circle cx="12" cy="12" r="9" />
              </InspectorAction>
            </div>
          </div>
        ) : (
          <div className="grid h-full place-items-center px-6 text-center">
            <p className="text-[12.5px] text-neutral-400">{t("blame.selectLinePrompt")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
