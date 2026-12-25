import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MergeConflictPreview } from "@/lib/api";
import { cn } from "@/lib/cn";
import { MergePreviewFiles } from "@/components/chrome/merge-preview";
import { MenuItem } from "@/components/ui/menu";
import { ChevronRightIcon } from "@/components/ui/icons";

/** Expander under the Merge row listing the files that merge would conflict in.
 * Collapsed at first: the answer lands after the menu opens, and a tall panel
 * would push the rows below out from under the pointer. */
export function MergeConflictPreviewPanel({ preview }: { preview: MergeConflictPreview }) {
  const { t } = useTranslation("conflicts");
  const [open, setOpen] = useState(false);
  if (preview.conflicts.length === 0) return null;
  return (
    // Indented to the verb text above (`px-2` + 28px tile + 10px gap).
    <div className="pb-1 pl-[46px] pr-2">
      <MenuItem
        closeOnClick={false}
        label={t("mergePreview.filesHeading")}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-ml-1.5 flex h-6 w-full items-center gap-1 rounded-md px-1.5 text-left text-[11.5px] font-medium text-neutral-500 data-highlighted:bg-black/5 dark:text-neutral-400 dark:data-highlighted:bg-white/5"
      >
        {t("mergePreview.filesHeading")}
        <ChevronRightIcon aria-hidden className={cn("h-3 w-3 transition-transform", open && "rotate-90")} />
      </MenuItem>
      {open && <MergePreviewFiles files={preview.conflicts} />}
    </div>
  );
}
