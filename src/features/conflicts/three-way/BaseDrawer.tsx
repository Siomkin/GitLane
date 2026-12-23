// The common ancestor's lines for the focused conflict, docked below the
// columns.

import { useTranslation } from "react-i18next";
import { CodeTokens } from "@/components/ui/CodeTokens";
import { VirtualLines } from "@/components/ui/VirtualLines";
import { CloseIcon } from "@/components/ui/icons";
import { languageForPath } from "@/lib/highlight";
import type { LayoutItem } from "./layout";
import { stripCr } from "./lineDiff";
import { CODE_BOX, LINE_H, NUM, NUM_W } from "./styles";

export const BaseDrawer = ({
  path,
  item,
  total,
  noAncestor,
  onClose,
}: {
  path: string;
  item: LayoutItem | undefined;
  total: number;
  /** Both sides added the file, so there is no ancestor to show. */
  noAncestor: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation("conflicts");
  const base = item?.block.base;
  const start = item?.block.baseStart;
  return (
    <section
      aria-label={t("base.title")}
      className="flex max-h-44 shrink-0 flex-col border-t border-sky-500/25 bg-sky-500/[0.05]"
    >
      <div className="flex h-7 shrink-0 items-center gap-2 px-2.5 text-[11px]">
        <span className="rounded bg-sky-500/20 px-1.5 text-[10px] font-bold uppercase leading-4 text-sky-700 dark:text-sky-300">
          {t("base.badge")}
        </span>
        <span className="font-semibold text-neutral-700 dark:text-neutral-200">{t("base.title")}</span>
        {item && (
          <span className="text-neutral-500 dark:text-neutral-400">
            {t("base.conflict", { current: item.conflictNo, total })}
          </span>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("base.close")}
          title={t("base.close")}
          className="ml-auto grid h-5 w-5 place-items-center rounded text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <CloseIcon className="h-3 w-3" />
        </button>
      </div>
      <div className="min-h-0 overflow-auto pb-1.5" style={CODE_BOX}>
        {base?.length ? (
          <VirtualLines lines={base} lineHeight={LINE_H}>
            {(i) => (
              <div className="flex">
                <span className={NUM} style={{ width: NUM_W }}>
                  {start ? start + i : ""}
                </span>
                <CodeTokens content={stripCr(base[i] ?? "")} lang={languageForPath(path)} />
              </div>
            )}
          </VirtualLines>
        ) : (
          <p className="px-3 font-sans text-[12px] text-neutral-500 dark:text-neutral-400">
            {t(noAncestor ? "base.none" : base ? "base.empty" : "base.unavailable")}
          </p>
        )}
      </div>
    </section>
  );
};
