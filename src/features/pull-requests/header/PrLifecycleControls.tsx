import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import { PR_PENDING_ACTION, anyPrActionPending, isPrActionPending, usePulls } from "@/store/pulls";
import { useUi } from "@/store/ui";
import { InlineSpinner } from "@/components/ui/Loading";
import type { PrSummary } from "@/lib/prs";
import { PR_ACTION_KEY, useKeyedPrAction } from "@/features/pull-requests/usePrAction";
import { outlineBtn } from "./prActionStyles";
import { CheckIcon, RefreshIcon } from "@/components/ui/icons";

/** Reopen (closed) / Ready (draft) state buttons. Close lives in PrMoreMenu. */
export const PrLifecycleControls = ({ pr }: { pr: PrSummary }) => {
  const { t } = useTranslation("pulls");
  const setPrState = usePulls((s) => s.setPrState);
  const pending = usePulls(anyPrActionPending());
  const expectedStateAction = pr.state === "closed" ? "reopen" : pr.state === "open" && pr.draft ? "ready" : null;
  // Hooks run even for states this control renders nothing for (e.g. merged),
  // where there is no expected verb — nothing can be pending *for this button*
  // then, so the selector is a constant false rather than a verb-less match.
  const statePending = usePulls(
    expectedStateAction
      ? isPrActionPending(PR_PENDING_ACTION.State, pr.num, { stateAction: expectedStateAction })
      : () => false,
  );
  const requestConfirm = useUi((s) => s.requestConfirm);
  const { pendingKey, start } = useKeyedPrAction();

  if (pr.state === "closed") {
    const reopening = pendingKey === PR_ACTION_KEY.Reopen || statePending;
    return (
      <button type="button"
        disabled={pending}
        aria-busy={reopening}
        onClick={() =>
          requestConfirm({
            title: localized("pulls:lifecycle.reopenTitle", { num: pr.num }),
            message: localized("pulls:lifecycle.reopenMessage"),
            confirmLabel: localized("pulls:lifecycle.reopen"),
            onConfirm: () => void start(PR_ACTION_KEY.Reopen, () => setPrState(pr.num, pr.url, "reopen")),
          })
        }
        className={outlineBtn}
      >
        {reopening ? (
          <InlineSpinner className="h-4 w-4" />
        ) : (
          <RefreshIcon className="h-4 w-4" />
        )}
        {reopening ? t("lifecycle.reopening") : t("lifecycle.reopen")}
      </button>
    );
  }
  if (pr.state === "open" && pr.draft) {
    const markingReady = pendingKey === PR_ACTION_KEY.Ready || statePending;
    return (
      <button type="button"
        disabled={pending}
        aria-busy={markingReady}
        onClick={() =>
          requestConfirm({
            title: localized("pulls:lifecycle.readyTitle", { num: pr.num }),
            message: localized("pulls:lifecycle.readyMessage"),
            confirmLabel: localized("pulls:lifecycle.readyConfirm"),
            onConfirm: () => void start(PR_ACTION_KEY.Ready, () => setPrState(pr.num, pr.url, "ready")),
          })
        }
        className={outlineBtn}
      >
        {markingReady ? (
          <InlineSpinner className="h-4 w-4" />
        ) : (
          <CheckIcon strokeWidth="1.8" className="h-4 w-4" />
        )}
        {markingReady ? t("lifecycle.markingReady") : t("lifecycle.ready")}
      </button>
    );
  }
  return null;
};
