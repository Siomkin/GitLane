import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { basename, dirname } from "@/lib/paths";
import type { OperationFile } from "@/store/repo";
import { AgentSpinner } from "@/features/changes/agent-run/AgentSpinner";
import type { AiRunState } from "./ai-resolve";
import { CheckIcon } from "@/components/ui/icons";

const WarnDot = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3">
    <path d="M12 8v5M12 16h.01" />
    <circle cx="12" cy="12" r="9" />
  </svg>
);

export const ConflictFileRow = ({
  file,
  selected,
  aiState,
  oursSub,
  theirsSub,
  onOpen,
  onAcceptOurs,
  onAcceptTheirs,
}: {
  file: OperationFile;
  selected: boolean;
  /** This file's agent run, when one is in flight, waiting, or answered — the
   * only place a sweep on an unopened file is visible. */
  aiState?: AiRunState;
  /** Operation-aware side labels (rebase inverts ours/theirs) for the button
   * tooltips, so resolving from the list can't pick the opposite side. */
  oursSub: string;
  theirsSub: string;
  onOpen: () => void;
  onAcceptOurs: () => void;
  onAcceptTheirs: () => void;
}) => {
  const { t } = useTranslation("conflicts");
  const dir = dirname(file.path);
  const suffix =
    file.kind === "deleted"
      ? file.deletedSide === "both"
        ? t("fileRow.deletedByBoth")
        : t("fileRow.deletedOn", { side: file.deletedSide === "ours" ? oursSub : theirsSub })
      : file.kind === "binary"
        ? t("fileRow.binary")
        : "";
  const ariaLabel = aiState
    ? t("fileRow.openAriaWithAi", { path: file.path, state: t(`fileRow.aiState.${aiState}`) })
    : t("fileRow.openAria", { path: file.path });

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "group relative flex h-12 cursor-pointer items-center gap-2.5 rounded-lg pl-2.5 pr-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
        selected ? "bg-[var(--accent-soft)]" : "hover:bg-black/5 dark:hover:bg-white/5",
      )}
    >
      {/* The status badge doubles as the agent indicator: a file being resolved
          is neither settled nor merely conflicted, and giving it its own slot
          would shift every row's layout for the duration of a sweep. */}
      <div
        className={cn(
          "grid h-5 w-5 shrink-0 place-items-center rounded-full",
          file.resolved
            ? "bg-[var(--accent)] text-white"
            : aiState === "resolving"
              ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
              : "bg-amber-100 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300",
        )}
      >
        {file.resolved ? (
          <CheckIcon strokeWidth="2.4" className="h-3 w-3" />
        ) : aiState === "resolving" ? (
          <AgentSpinner className="size-3" />
        ) : (
          <WarnDot />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] leading-tight text-neutral-800 dark:text-neutral-100">
          {basename(file.path)}
        </div>
        <div className="truncate text-[11px] leading-tight text-neutral-400">
          {dir}
          {suffix}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {/* "resolving" needs no chip — the spinner already says it. These two
            are states the badge can't show, and they hide on hover so the
            Ours/Theirs buttons keep their room. */}
        {!file.resolved && (aiState === "queued" || aiState === "proposed") && (
          <span
            className={cn(
              "grid h-4 place-items-center rounded px-1 text-[9px] font-bold group-hover:hidden",
              aiState === "proposed"
                ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
                : "bg-neutral-400/20 text-neutral-500",
            )}
          >
            {aiState === "proposed" ? t("fileRow.chipReady") : t("fileRow.chipQueued")}
          </span>
        )}
        {file.kind === "deleted" && (
          <span className="grid h-4 place-items-center rounded bg-rose-500/15 px-1 text-[9px] font-bold text-rose-500 group-hover:hidden">
            {t("fileRow.chipDel")}
          </span>
        )}
        {file.kind === "binary" && (
          <span className="grid h-4 place-items-center rounded bg-neutral-400/20 px-1 text-[9px] font-bold text-neutral-500 group-hover:hidden">
            {t("fileRow.chipBin")}
          </span>
        )}
        {file.resolved ? (
          <span className="hidden text-[10px] font-semibold text-[color:var(--accent)] group-hover:inline">
            {t("fileRow.resolved")}
          </span>
        ) : (
          <div className="hidden items-center gap-1 group-hover:flex">
            <button type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAcceptOurs();
              }}
              onKeyDown={(e) => e.stopPropagation()}
              title={t("fileRow.acceptTitle", { side: oursSub })}
              aria-label={t("fileRow.acceptAria", { side: oursSub, path: file.path })}
              className="h-6 rounded-md bg-[var(--accent-soft)] px-1.5 text-[10px] font-semibold text-[color:var(--accent)] hover:brightness-95"
            >
              {t("fileRow.ours")}
            </button>
            <button type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAcceptTheirs();
              }}
              onKeyDown={(e) => e.stopPropagation()}
              title={t("fileRow.acceptTitle", { side: theirsSub })}
              aria-label={t("fileRow.acceptAria", { side: theirsSub, path: file.path })}
              className="h-6 rounded-md bg-[var(--theirs-soft)] px-1.5 text-[10px] font-semibold text-[color:var(--theirs)] hover:brightness-95"
            >
              {t("fileRow.theirs")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
