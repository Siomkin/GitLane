import { useTranslation } from "react-i18next";
import { FolderIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

/** The full-window affordance while OS files/folders hover the window
 * (issue #717): a dashed accent ring inset from the window edge, a soft accent
 * wash, and a centered card with a folder icon and concise hint. Purely visual
 * and `pointer-events-none` — the drop itself is received by the webview's
 * native drag handler (tauri.conf.json `dragDropEnabled`), never by the DOM. */
export const FolderDropOverlay = () => {
  const { t } = useTranslation("onboarding");
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[55]">
      <div className="absolute inset-0 bg-[var(--accent-soft)]" />
      <div className="absolute inset-2 rounded-xl border-2 border-dashed border-[color:var(--accent)]" />
      <div
        className={cn(
          "absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-3",
          "rounded-xl border border-black/10 bg-white px-4 py-2.5 shadow-[var(--shadow-pop)]",
          "dark:border-white/10 dark:bg-neutral-800",
        )}
      >
        <span className="grid h-[34px] w-[34px] flex-none place-items-center rounded-lg bg-[var(--accent-soft)] text-[color:var(--accent)]">
          <FolderIcon className="h-[18px] w-[18px]" />
        </span>
        <div className="flex flex-col gap-0.5">
          <div className="whitespace-nowrap text-[14px] font-medium leading-snug text-neutral-800 dark:text-neutral-100">
            {t("folderDrop.overlayHint")}
          </div>
          <div className="whitespace-nowrap text-[11px] text-neutral-500 dark:text-neutral-400">
            {t("folderDrop.overlaySubhint")}
          </div>
        </div>
      </div>
    </div>
  );
};
