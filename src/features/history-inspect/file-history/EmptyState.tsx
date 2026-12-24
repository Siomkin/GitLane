import { useTranslation } from "react-i18next";

/** Shown when the walk finished and no commit ever touched the path. */
export function EmptyState() {
  const { t } = useTranslation("review");
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-neutral-400">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-7 w-7">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
      </svg>
      <p className="text-[13px]">{t("fileHistory.empty")}</p>
    </div>
  );
}
