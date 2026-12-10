import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

/** The full-window affordance while OS files/folders hover the window
 * (issue #717): a dashed accent ring inset from the window edge, a faint
 * wash, and a centered hint. Purely visual and `pointer-events-none` — the
 * drop itself is received by the webview's native drag handler
 * (tauri.conf.json `dragDropEnabled`), never by the DOM. */
export const FolderDropOverlay = () => {
  const { t } = useTranslation("onboarding");
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[55]">
      <div className="absolute inset-0 bg-[var(--accent-soft)]/40" />
      <div className="absolute inset-2 rounded-xl border-2 border-dashed border-[color:var(--accent)]" />
      <div
        className={cn(
          "absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          "rounded-xl border border-black/10 bg-white px-4 py-2 text-[14px] font-medium text-neutral-700 shadow-lg",
          "dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200",
        )}
      >
        {t("folderDrop.overlayHint")}
      </div>
    </div>
  );
};
