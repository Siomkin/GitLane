// Shared segmented toggle for switching single-file diffs between 3-line hunks
// ("Changes") and the entire unfolded file ("Full file").

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { reviewModeButton, reviewSegmentTrack } from "./ReviewViewControls";

export function DiffContextToggle({
  value,
  onChange,
  className,
  fullWidth = false,
}: {
  value?: boolean;
  onChange?: (wholeFile: boolean) => void;
  className?: string;
  fullWidth?: boolean;
}) {
  const { t } = useTranslation("review");
  const storeValue = useUi((s) => s.diffWholeFile);
  const storeSet = useRepo((s) => s.setDiffWholeFile);
  const wholeFile = value ?? storeValue;
  const handleChange = onChange ?? storeSet;

  return (
    <div
      role="group"
      aria-label={t("header.contextToggleAria")}
      className={reviewSegmentTrack(fullWidth, className)}
    >
      <button
        type="button"
        aria-pressed={!wholeFile}
        title={t("header.changesTitle")}
        className={cn(reviewModeButton(!wholeFile), fullWidth && "flex-1")}
        onClick={() => handleChange(false)}
      >
        {t("header.changes")}
      </button>
      <button
        type="button"
        aria-pressed={wholeFile}
        title={t("header.fullFileTitle")}
        className={cn(reviewModeButton(wholeFile), fullWidth && "flex-1")}
        onClick={() => handleChange(true)}
      >
        {t("header.fullFile")}
      </button>
    </div>
  );
}
