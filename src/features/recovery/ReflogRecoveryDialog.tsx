import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ReflogEntry } from "@/lib/api";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useBranchOp } from "@/components/chrome/overlays/shared";
import { ReflogEntryRow } from "./ReflogEntryRow";

export const ReflogRecoveryDialog = () => {
  const { t } = useTranslation("graph");
  const open = useUi((s) => s.recoveryOpen);
  const close = useUi((s) => s.closeRecovery);
  const requestPrompt = useUi((s) => s.requestPrompt);
  const repoPath = useRepo((s) => s.summary?.path);
  const entries = useRepo((s) => s.reflogEntries);
  const truncated = useRepo((s) => s.reflogTruncated);
  const loading = useRepo((s) => s.reflogLoading);
  const error = useRepo((s) => s.reflogError);
  const loadReflog = useRepo((s) => s.loadReflog);
  const createBranchAt = useRepo((s) => s.createBranchAt);
  const checkoutDetached = useRepo((s) => s.checkoutDetached);
  const run = useBranchOp();
  // Gates the empty-state message: stays false until the first load for the
  // current open/repo resolves, so the one frame between "entries reset to []"
  // and "reflogLoading flips true" doesn't flash "No reflog entries found".
  const [ready, setReady] = useState(false);

  // Reload whenever the dialog opens or the active repo changes underneath it: a
  // repo switch resets `reflogEntries` to [] without re-running this effect, so
  // keying on `repoPath` keeps the list bound to the currently-open repo rather
  // than showing a stale "No reflog entries found". GL-42 review.
  useEffect(() => {
    // Reset on close too: otherwise `ready` stays true and a reopen (or open
    // after a repo switch) flashes the previous repo's entries / a false "No
    // reflog entries" for one frame before the load below re-runs. GL-42 review.
    if (!open) {
      setReady(false);
      return;
    }
    setReady(false);
    let cancelled = false;
    void loadReflog().finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [loadReflog, open, repoPath]);

  if (!open) return null;

  const createBranch = (entry: ReflogEntry, defaultName: string) => {
    close();
    requestPrompt({
      title: t("recovery.createBranchTitle", { shortOid: entry.shortOid }),
      message: t("recovery.createBranchMessage"),
      placeholder: t("recovery.createBranchPlaceholder"),
      defaultValue: defaultName,
      confirmLabel: t("recovery.createBranchConfirm"),
      onSubmit: (name) => void run(() => createBranchAt(name, entry.oid)),
    });
  };

  const checkout = (entry: ReflogEntry) => {
    close();
    void run(() => checkoutDetached(entry.oid));
  };

  return (
    <ModalFrame
      z={DIALOG_LAYER.Recovery}
      label={t("recovery.title")}
      bare
      panelClassName="flex max-h-[min(720px,calc(100vh-56px))] w-[min(820px,calc(100vw-48px))] flex-col"
      onDismiss={close}
    >
      <div className="border-b border-black/10 px-5 py-4 dark:border-white/10">
        <div className="text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
          {t("recovery.title")}
        </div>
        <div className="mt-1 text-[12.5px] leading-relaxed text-neutral-400">
          {t("recovery.description")}
        </div>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {loading || !ready ? (
          <div className="px-5 py-8 text-center text-[13px] text-neutral-400">{t("recovery.loading")}</div>
        ) : error ? (
          <div className="px-5 py-8 text-center text-[13px] text-rose-500">{error}</div>
        ) : entries.length === 0 ? (
          <div className="px-5 py-8 text-center text-[13px] text-neutral-400">{t("recovery.empty")}</div>
        ) : (
          <>
            {entries.map((entry) => (
              <ReflogEntryRow
                key={`${entry.selector || entry.shortSelector}:${entry.oid}:${entry.timestamp}`}
                entry={entry}
                onBranch={createBranch}
                onCheckout={checkout}
              />
            ))}
            {truncated && (
              <div className="px-5 py-2.5 text-[12.5px] text-neutral-400">
                {t("recovery.truncated", { count: entries.length })}
              </div>
            )}
          </>
        )}
      </div>
      <div className="flex justify-end border-t border-black/10 px-5 py-3 dark:border-white/10">
        <button
          type="button"
          onClick={close}
          className="h-9 rounded-lg px-4 text-[13px] text-neutral-600 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5"
        >
          {t("recovery.close")}
        </button>
      </div>
    </ModalFrame>
  );
};
