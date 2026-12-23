import { useTranslation } from "react-i18next";
import { ToolbarOverflow } from "@/components/ui/ToolbarOverflow";
import type { DiffMode } from "@/lib/ui";
import { DiffContextToggle } from "./DiffContextToggle";
import { DiffWhitespaceSelect } from "./DiffWhitespaceSelect";
import { DiffLayoutToggle, MarkdownViewToggle, type MdView } from "./ReviewViewControls";

export interface ReviewHeaderOverflowMenuProps {
  mode: DiffMode;
  onModeChange: (mode: DiffMode) => void;
  markdown: boolean;
  mdView: MdView;
  onMdViewChange: (view: MdView) => void;
  showLayoutToggle: boolean;
}

/** Overflow `…` popover hosting secondary diff view controls when `ReviewHeader`
 * enters the narrow `"overflow"` tier. */
export function ReviewHeaderOverflowMenu({
  mode,
  onModeChange,
  markdown,
  mdView,
  onMdViewChange,
  showLayoutToggle,
}: ReviewHeaderOverflowMenuProps) {
  const { t } = useTranslation("review");

  return (
    <ToolbarOverflow label={t("header.moreViewOptions")} className="space-y-3">
      {markdown && (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
            {t("header.overflowView")}
          </div>
          <MarkdownViewToggle value={mdView} onChange={onMdViewChange} fullWidth />
        </div>
      )}
      {showLayoutToggle && (
        <>
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {t("header.overflowLayout")}
            </div>
            <DiffLayoutToggle value={mode} onChange={onModeChange} fullWidth />
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {t("header.overflowContext")}
            </div>
            <DiffContextToggle fullWidth />
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {t("header.overflowWhitespace")}
            </div>
            <DiffWhitespaceSelect size="sm" wrapperClassName="w-full" className="w-full" />
          </div>
        </>
      )}
    </ToolbarOverflow>
  );
}
