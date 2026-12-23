// Shared toolbar dropdown for the global diff whitespace-ignore preference
// (`none`, `eol`, `change`, `all`). Wraps `Select` so Linux WebKitGTK never
// reverts to native chrome and `no-raw-select.test.ts` stays green.

import { useTranslation } from "react-i18next";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { DiffWhitespace, focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

const OPTIONS: ReadonlyArray<{
  value: DiffWhitespace;
  labelKey:
    | "header.whitespace.none"
    | "header.whitespace.eol"
    | "header.whitespace.change"
    | "header.whitespace.all";
}> = [
  { value: DiffWhitespace.None, labelKey: "header.whitespace.none" },
  { value: DiffWhitespace.Eol, labelKey: "header.whitespace.eol" },
  { value: DiffWhitespace.Change, labelKey: "header.whitespace.change" },
  { value: DiffWhitespace.All, labelKey: "header.whitespace.all" },
];

export function DiffWhitespaceSelect({
  value,
  onChange,
  size = "sm",
  className,
  wrapperClassName,
}: {
  value?: DiffWhitespace;
  onChange?: (mode: DiffWhitespace) => void;
  /** `sm` (`h-7`) fits ReviewHeader / InspectHeader; `md` (`h-8`) fits ChangesWorkspace / StackedReview. */
  size?: "sm" | "md";
  className?: string;
  wrapperClassName?: string;
}) {
  const { t } = useTranslation("review");
  const storeValue = useUi((s) => s.diffWhitespace);
  const storeSet = useRepo((s) => s.setDiffWhitespace);
  const current = value ?? storeValue;
  const handleChange = onChange ?? storeSet;
  const active = current !== DiffWhitespace.None;

  return (
    <Select
      aria-label={t("header.whitespaceAria")}
      title={t("header.whitespaceTitle")}
      value={current}
      onChange={(e) => handleChange(e.target.value as DiffWhitespace)}
      wrapperClassName={wrapperClassName ?? "flex-none"}
      className={cn(
        "cursor-pointer rounded-lg border pl-2.5 text-[12px] font-medium transition",
        size === "sm" ? "h-7" : "h-8",
        active
          ? "border-[color:var(--accent)]/40 bg-[var(--accent-soft)] text-neutral-800 dark:text-neutral-100"
          : "border-black/10 bg-white text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-white/5",
        focusRing,
        className,
      )}
    >
      {OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value} className="dark:bg-neutral-800">
          {t(opt.labelKey)}
        </option>
      ))}
    </Select>
  );
}
