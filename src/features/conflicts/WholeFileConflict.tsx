// Conflicts that can't be merged line by line — modify/delete, binary, too
// large — resolved by picking one side's whole file.

import { useTranslation } from "react-i18next";
import { WarningIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { basename } from "@/lib/paths";
import type { OperationFile } from "@/store/repo";

const WholeFileCard = ({
  title,
  detail,
  primaryLabel,
  primaryTone,
  secondaryLabel,
  secondaryTone,
  onPrimary,
  onSecondary,
}: {
  title: string;
  detail: string;
  primaryLabel: string;
  primaryTone: "accent" | "theirs";
  /** Omitted when there's only one sensible resolution (both-deleted). */
  secondaryLabel?: string;
  secondaryTone?: "rose" | "theirs";
  onPrimary: () => void;
  onSecondary?: () => void;
}) => (
  <div className="mx-auto max-w-[640px] px-6 py-10">
    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/20 dark:bg-amber-400/10">
      <WarningIcon strokeWidth="1.9" className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
      <div>
        <div className="text-[13.5px] font-semibold text-neutral-800 dark:text-neutral-100">{title}</div>
        <div className="mt-0.5 text-[12.5px] text-neutral-500 dark:text-neutral-400">{detail}</div>
      </div>
    </div>
    <div className={cn("mt-4 grid gap-3", secondaryLabel ? "grid-cols-2" : "grid-cols-1")}>
      <button type="button"
        onClick={onPrimary}
        className={cn(
          "rounded-xl border p-3.5 text-left transition-colors",
          primaryTone === "accent"
            ? "border-black/10 hover:border-[color:var(--accent)]/50 dark:border-white/10"
            : "border-black/10 hover:border-[color:var(--theirs)]/50 dark:border-white/10",
        )}
      >
        <span
          className={cn(
            "text-[13px] font-semibold",
            primaryTone === "accent" ? "text-[color:var(--accent)]" : "text-[color:var(--theirs)]",
          )}
        >
          {primaryLabel}
        </span>
      </button>
      {secondaryLabel && (
        <button type="button"
          onClick={onSecondary}
          className={cn(
            "rounded-xl border p-3.5 text-left transition-colors",
            secondaryTone === "rose"
              ? "border-black/10 hover:border-rose-400/50 dark:border-white/10"
              : "border-black/10 hover:border-[color:var(--theirs)]/50 dark:border-white/10",
          )}
        >
          <span
            className={cn(
              "text-[13px] font-semibold",
              secondaryTone === "rose" ? "text-rose-500" : "text-[color:var(--theirs)]",
            )}
          >
            {secondaryLabel}
          </span>
        </button>
      )}
    </div>
  </div>
);

export const WholeFileConflict = ({
  file,
  tooLarge,
  oursSub,
  theirsSub,
  onAcceptSide,
}: {
  file: OperationFile;
  /** Past the read cap, as opposed to binary. */
  tooLarge: boolean;
  oursSub: string;
  theirsSub: string;
  onAcceptSide: (side: "ours" | "theirs") => void;
}) => {
  const { t } = useTranslation("conflicts");
  if (file.kind === "deleted" && file.deletedSide === "both") {
    // DD conflict (e.g. rename/rename): neither side kept a version, so the
    // only resolution is confirming the deletion.
    return (
      <WholeFileCard
        title={t("editor.wholeFile.deletedBothTitle", { ours: oursSub, theirs: theirsSub })}
        detail={t("editor.wholeFile.deletedBothDetail", { path: file.path })}
        primaryLabel={t("editor.wholeFile.acceptDeletion")}
        primaryTone="accent"
        onPrimary={() => onAcceptSide("ours")}
      />
    );
  }
  if (file.kind === "deleted") {
    const byOurs = file.deletedSide === "ours";
    return (
      <WholeFileCard
        title={t(byOurs ? "editor.wholeFile.deletedOursTitle" : "editor.wholeFile.deletedTheirsTitle", {
          ours: oursSub,
          theirs: theirsSub,
        })}
        detail={t("editor.wholeFile.deletedDetail", { path: file.path })}
        primaryLabel={byOurs ? t("editor.wholeFile.acceptDeletion") : t("editor.wholeFile.keepSide", { side: oursSub })}
        primaryTone="accent"
        secondaryLabel={byOurs ? t("editor.wholeFile.keepSide", { side: theirsSub }) : t("editor.wholeFile.acceptDeletion")}
        secondaryTone={byOurs ? "theirs" : "rose"}
        onPrimary={() => onAcceptSide("ours")}
        onSecondary={() => onAcceptSide("theirs")}
      />
    );
  }
  return (
    <WholeFileCard
      title={t(tooLarge ? "editor.wholeFile.tooLargeTitle" : "editor.wholeFile.binaryTitle")}
      detail={t("editor.wholeFile.bothChangedDetail", { name: basename(file.path) })}
      primaryLabel={t("editor.wholeFile.keepSide", { side: oursSub })}
      primaryTone="accent"
      secondaryLabel={t("editor.wholeFile.takeSide", { side: theirsSub })}
      secondaryTone="theirs"
      onPrimary={() => onAcceptSide("ours")}
      onSecondary={() => onAcceptSide("theirs")}
    />
  );
};
