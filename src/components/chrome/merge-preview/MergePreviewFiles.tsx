import { useTranslation } from "react-i18next";
import type { MergePreviewFile } from "@/lib/api";
import { basename, dirname } from "@/lib/paths";

/** The files a previewed merge would leave conflicted, each with its region count. */
export function MergePreviewFiles({ files }: { files: MergePreviewFile[] }) {
  const { t } = useTranslation("conflicts");
  return (
    <div>
      <div className="pb-1 text-[11px] text-neutral-400 dark:text-neutral-500">{t("mergePreview.dryRun")}</div>
      <ul className="max-h-40 divide-y divide-black/5 overflow-y-auto dark:divide-white/5">
        {files.map(({ path, regions }) => {
          const dir = dirname(path);
          return (
            <li key={path} title={path} className="flex items-center gap-2 py-1">
              <span className="flex min-w-0 flex-1 font-mono text-[11.5px] text-neutral-700 dark:text-neutral-200">
                {dir && <span className="truncate text-neutral-400 dark:text-neutral-500">{dir}</span>}
                <span className="max-w-full flex-none truncate">{basename(path)}</span>
              </span>
              <span className="flex-none rounded-full bg-[var(--nf-warning-soft)] px-2 text-[11px] font-medium text-[color:var(--nf-warning)]">
                {regions === 0 ? t("mergePreview.nonText") : t("mergePreview.regions", { count: regions })}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
