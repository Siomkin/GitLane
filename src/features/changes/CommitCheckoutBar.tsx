import { useTranslation } from "react-i18next";
import { CheckIcon, CheckoutIcon, CommitIcon, StashIcon } from "@/components/ui/icons";
import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useInspectorCommit } from "./useInspectorCommit";

/** The selected commit's identity pill + Checkout action, shown at the left of
 * the right-panel header (Details tab). Split out of `CommitInspector` so the
 * commit id and its primary action sit on the header line next to the tabs,
 * while the inspector body owns the message, metadata, and file list. */
export function CommitCheckoutBar() {
  const { t } = useTranslation("changes");
  const checkoutDetached = useRepo((state) => state.checkoutDetached);
  const showToast = useUi((state) => state.showToast);
  const { selected, selectedStash, selectedOid, selectedShortLabel } = useInspectorCommit();

  const { copied, copy } = useCopyFeedback();

  if (!selectedOid) return null;

  const copySha = () => void copy(selectedOid);

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={copySha}
        title={t("checkoutBar.copySha")}
        aria-label={copied ? t("checkoutBar.shaCopied") : t("checkoutBar.copySha")}
        className={cn(
          "inline-flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs transition-colors duration-200",
          focusRing,
          copied
            ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
            : "bg-black/[0.05] text-neutral-500 hover:bg-black/[0.08] dark:bg-white/[0.06] dark:text-neutral-400 dark:hover:bg-white/[0.1]",
        )}
      >
        {copied ? (
          <>
            <CheckIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t("checkoutBar.copied")}</span>
          </>
        ) : (
          <>
            {selectedStash && !selected ? (
              <StashIcon className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            ) : (
              <CommitIcon className="h-3 w-3 shrink-0 opacity-75" />
            )}
            <span className="truncate">{selectedShortLabel}</span>
          </>
        )}
      </button>
      {selected ? (
        <button
          type="button"
          title={t("checkoutBar.checkout")}
          aria-label={t("checkoutBar.checkout")}
          className={cn(
            // 368px content box = 370px panel width minus the 1px left+right border on @container <aside>.
            "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-black/10 px-2 @[368px]:px-2.5 text-[13px] text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
            focusRing,
          )}
          onClick={() => void checkoutDetached(selected.id).catch((e) => showToast(e, "error"))}
        >
          <CheckoutIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden @[368px]:inline">{t("checkoutBar.checkout")}</span>
        </button>
      ) : null}
    </div>
  );
}
