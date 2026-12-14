import { useTranslation } from "react-i18next";
import { CodeIcon, EyeIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { type DiffMode, focusRing } from "@/lib/ui";

/** How a markdown file is shown: the raw diff ("code") or rendered ("preview"). */
export type MdView = "code" | "preview";

export function reviewSegmentTrack(fullWidth = false, className?: string) {
  return cn(
    "flex shrink-0 rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]",
    fullWidth && "w-full",
    className,
  );
}

export function reviewModeButton(active: boolean) {
  return cn(
    "h-6 shrink-0 whitespace-nowrap rounded-md px-2.5",
    focusRing,
    active
      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );
}

/** Shared `Code | Preview` segmented toggle for Markdown diffs, used inline in
 * `ReviewHeader` and stacked inside `ReviewHeaderOverflowMenu`. */
export function MarkdownViewToggle({
  value,
  onChange,
  fullWidth = false,
}: {
  value: MdView;
  onChange: (view: MdView) => void;
  fullWidth?: boolean;
}) {
  const { t } = useTranslation("review");
  return (
    <div
      role="group"
      aria-label={t("header.overflowView")}
      className={reviewSegmentTrack(fullWidth)}
    >
      <button
        type="button"
        aria-pressed={value === "code"}
        className={cn(
          reviewModeButton(value === "code"),
          "flex items-center gap-1.5",
          fullWidth && "flex-1 justify-center",
        )}
        title={t("header.showRawDiff")}
        onClick={() => onChange("code")}
      >
        <CodeIcon width={13} height={13} className="shrink-0" />
        {t("header.code")}
      </button>
      <button
        type="button"
        aria-pressed={value === "preview"}
        className={cn(
          reviewModeButton(value === "preview"),
          "flex items-center gap-1.5",
          fullWidth && "flex-1 justify-center",
        )}
        title={t("header.renderMarkdown")}
        onClick={() => onChange("preview")}
      >
        <EyeIcon width={13} height={13} className="shrink-0" />
        {t("header.preview")}
      </button>
    </div>
  );
}

/** Shared `Unified | Split` segmented toggle for text line diffs, used inline
 * in `ReviewHeader` and stacked inside `ReviewHeaderOverflowMenu`. */
export function DiffLayoutToggle({
  value,
  onChange,
  fullWidth = false,
}: {
  value: DiffMode;
  onChange: (mode: DiffMode) => void;
  fullWidth?: boolean;
}) {
  const { t } = useTranslation("review");
  return (
    <div
      role="group"
      aria-label={t("header.overflowLayout")}
      className={reviewSegmentTrack(fullWidth)}
    >
      <button
        type="button"
        aria-pressed={value === "unified"}
        className={cn(reviewModeButton(value === "unified"), fullWidth && "flex-1")}
        onClick={() => onChange("unified")}
      >
        {t("header.unified")}
      </button>
      <button
        type="button"
        aria-pressed={value === "split"}
        className={cn(reviewModeButton(value === "split"), fullWidth && "flex-1")}
        onClick={() => onChange("split")}
      >
        {t("header.split")}
      </button>
    </div>
  );
}
