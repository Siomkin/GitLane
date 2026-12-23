import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { ChangesView } from "@/lib/ui";

const btn = (active: boolean) =>
  cn(
    "px-2.5 h-6 rounded-md",
    active
      ? "bg-white dark:bg-neutral-700 shadow-sm font-medium text-neutral-800 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );

/** Staging area / Include switch for the Changes tab — the same segmented idiom
 * as the Path / Tree toggle. Both views edit the git index; this only picks how
 * the list and the diff present it. */
export function ChangesViewToggle({
  view,
  onChange,
}: {
  view: ChangesView;
  onChange: (view: ChangesView) => void;
}) {
  const { t } = useTranslation("changes");
  const include = view === ChangesView.Include;
  return (
    <div
      role="group"
      aria-label={t("viewToggle.changesViewAria")}
      className="flex rounded-lg bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.06]"
    >
      <button
        type="button"
        aria-pressed={!include}
        className={btn(!include)}
        onClick={() => onChange(ChangesView.Staging)}
      >
        {t("viewToggle.stagingArea")}
      </button>
      <button
        type="button"
        aria-pressed={include}
        className={btn(include)}
        onClick={() => onChange(ChangesView.Include)}
      >
        {t("viewToggle.include")}
      </button>
    </div>
  );
}
