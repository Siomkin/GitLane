// Shared segmented toggle for switching single-file diffs between 3-line hunks
// ("Changes") and the entire unfolded file ("Full file").

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

export function DiffContextToggle({
  value,
  onChange,
}: {
  value?: boolean;
  onChange?: (wholeFile: boolean) => void;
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
      className="flex rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]"
    >
      <button
        type="button"
        aria-pressed={!wholeFile}
        title={t("header.changesTitle")}
        className={segmentButton(!wholeFile)}
        onClick={() => handleChange(false)}
      >
        {t("header.changes")}
      </button>
      <button
        type="button"
        aria-pressed={wholeFile}
        title={t("header.fullFileTitle")}
        className={segmentButton(wholeFile)}
        onClick={() => handleChange(true)}
      >
        {t("header.fullFile")}
      </button>
    </div>
  );
}

function segmentButton(active: boolean) {
  return cn(
    "h-6 rounded-md px-2.5",
    focusRing,
    active
      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );
}
