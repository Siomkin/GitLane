import { useState } from "react";
import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import type { PrSummary } from "@/lib/prs";
import { PR_PENDING_ACTION, anyPrActionPending, isPrActionPending, usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { InlineSpinner } from "@/components/ui/Loading";
import { PR_ACTION_KEY, useKeyedPrAction } from "@/features/pull-requests/usePrAction";
import { utilBtn } from "./prActionStyles";
import { CloseIcon } from "@/components/ui/icons";

/** "..." overflow menu for secondary PR actions. "Checkout branch" is a local
 * git op (any forge); `canClose` follows the provider's lifecycle support. */
export const PrMoreMenu = ({ pr, canClose }: { pr: PrSummary; canClose: boolean }) => {
  const { t } = useTranslation("pulls");
  const setPrState = usePulls((s) => s.setPrState);
  // Close is a PR write (setPrState); gate it on the same flag as the other
  // controls so a concurrent write can't start while one is already in flight.
  const busy = usePulls(anyPrActionPending());
  const statePending = usePulls(
    isPrActionPending(PR_PENDING_ACTION.State, pr.num, { stateAction: "close" }),
  );
  const checkoutBranch = useRepo((s) => s.checkoutBranch);
  const showToast = useUi((s) => s.showToast);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const { pendingKey, start } = useKeyedPrAction();
  const [open, setOpen] = useState(false);
  // Checkout is a repo write (not a `gh` PR action), so it tracks its own
  // pending flag. The trigger hosts feedback if the menu is dismissed while it runs.
  const [checkingOut, setCheckingOut] = useState(false);
  const closing = pendingKey === PR_ACTION_KEY.Close || statePending;

  const runCheckout = async () => {
    if (checkingOut) return;
    setCheckingOut(true);
    try {
      await checkoutBranch(pr.branch);
      setOpen(false);
    } catch (e) {
      showToast(e, "error");
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        title={
          closing
            ? t("more.closing")
            : checkingOut
              ? t("more.checkingOutBranch")
              : t("more.moreActions")
        }
        // Close runs after the menu has dismissed, so the overflow trigger is the
        // only control left on screen to host its in-flight feedback.
        disabled={closing || checkingOut}
        aria-busy={closing || checkingOut}
        className={utilBtn}
      >
        {closing || checkingOut ? (
          <InlineSpinner className="h-4 w-4" />
        ) : (
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
            <circle cx="12" cy="5" r="1.6" />
            <circle cx="12" cy="12" r="1.6" />
            <circle cx="12" cy="19" r="1.6" />
          </svg>
        )}
      </MenuTrigger>
      <MenuContent className="w-[208px] py-1.5">
        <MenuItem
          // Stays open while it runs: the row hosts the progress.
          closeOnClick={false}
          onClick={() => void runCheckout()}
          disabled={checkingOut}
          className="flex h-9 w-full items-center gap-2.5 px-3 text-left text-[13px] font-medium text-neutral-700 transition-colors data-highlighted:bg-black/5 data-disabled:opacity-45 dark:text-neutral-200 dark:data-highlighted:bg-white/5"
        >
          {checkingOut ? (
            <InlineSpinner className="h-4 w-4" />
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <path d="M12 3v12" />
              <path d="m7 11 5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
          )}
          {checkingOut ? t("more.checkingOut") : t("more.checkoutBranch")}
        </MenuItem>
        {pr.state === "open" && canClose && <MenuSeparator />}
        {pr.state === "open" && canClose && (
          <MenuItem
            disabled={busy}
            onClick={() => {
              requestConfirm({
                title: localized("pulls:more.closeTitle", { num: pr.num }),
                message: localized("pulls:more.closeMessage"),
                confirmLabel: localized("pulls:more.closeConfirm"),
                danger: true,
                onConfirm: () => void start(PR_ACTION_KEY.Close, () => setPrState(pr.num, pr.url, "close")),
              });
            }}
            className="flex h-9 w-full items-center gap-2.5 px-3 text-left text-[13px] font-medium text-rose-600 transition-colors data-highlighted:bg-rose-500/10 data-disabled:opacity-45 dark:text-rose-400"
          >
            <CloseIcon strokeWidth="2" className="h-4 w-4" />
            {t("more.closeConfirm")}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
};
