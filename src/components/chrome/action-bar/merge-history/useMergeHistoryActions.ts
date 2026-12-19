import { useCallback, useRef, useState } from "react";
import { MergeStepDirection, type MergeHistoryStep } from "@/lib/api";
import { workingChangeCount } from "@/lib/changeSummary";
import { i18n, localized } from "@/lib/i18n";
import { previewConfirm } from "@/components/chrome/overlays/menus/previewConfirm";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { deriveMergeHistoryView, needsConfirmForStep, type MergeHistoryView } from "./model";

export interface MergeHistoryActions {
  view: MergeHistoryView;
  busy: boolean;
  runMergeBack: () => void;
  runMergeForward: () => void;
  jumpToStep: (step: MergeHistoryStep, isActive: boolean) => void;
}

export function useMergeHistoryActions(): MergeHistoryActions {
  const summary = useRepo((s) => s.summary);
  const mergeHistory = useRepo((s) => s.mergeHistory);
  const mergeHistoryError = useRepo((s) => s.mergeHistoryError);
  const operation = useRepo((s) => s.operation);
  const changes = useRepo((s) => s.changes);
  const loading = useRepo((s) => s.loading);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const workCount = workingChangeCount(changes);
  const view = deriveMergeHistoryView({
    summary,
    mergeHistory,
    mergeHistoryError,
    hasOperation: !!operation,
    workCount,
    loading,
  });

  const executeStep = useCallback(
    (step: MergeHistoryStep, direction: MergeStepDirection) => {
      const repo = useRepo.getState();
      const active = repo.summary;
      const branch = active?.headBranch;
      if (!active || !branch || !active.headOid || busyRef.current) return;
      const originPath = active.path;
      const originHead = active.headOid;
      const targetOid = direction === MergeStepDirection.Back ? step.beforeOid : step.afterOid;
      const targetShort =
        direction === MergeStepDirection.Back ? step.beforeShort : step.afterShort;
      const inverseDirection =
        direction === MergeStepDirection.Back
          ? MergeStepDirection.Forward
          : MergeStepDirection.Back;

      const showInverseToast = () => {
        if (useRepo.getState().summary?.path !== originPath) return;
        const isBack = direction === MergeStepDirection.Back;
        useNotifications.getState().notify({
          kind: "success",
          title: i18n.t(
            isBack ? "chrome:mergeHistory.toast.undidTitle" : "chrome:mergeHistory.toast.restoredTitle",
            { source: step.source, branch },
          ),
          body: i18n.t(
            isBack ? "chrome:mergeHistory.toast.undidBody" : "chrome:mergeHistory.toast.restoredBody",
            { shortOid: targetShort },
          ),
          actions: [
            {
              label: i18n.t(
                isBack ? "chrome:mergeHistory.forward" : "chrome:mergeHistory.back",
              ),
              onClick: () => {
                if (useRepo.getState().summary?.path !== originPath) return;
                executeStep(step, inverseDirection);
              },
            },
          ],
        });
      };

      const openConfirm = () => {
        void previewConfirm({
          requestConfirm: useUi.getState().requestConfirm,
          title: localized("chrome:mergeHistory.confirmTitle", {
            branch,
            target: targetShort,
          }),
          message: localized("navigation:menus.resetSubmenu.hardMessage"),
          confirmLabel: localized("navigation:menus.resetSubmenu.confirmHard"),
          danger: true,
          headPrecondition: { branch, oid: originHead },
          preview: () => useRepo.getState().previewMergeReset(targetOid, branch),
          onConfirm: (preview) => {
            busyRef.current = true;
            setBusy(true);
            void useRepo
              .getState()
              .resetBranchTo(branch, targetShort, "hard", preview)
              .then(() => {
                showInverseToast();
              })
              .catch((error: unknown) => {
                useUi.getState().showToast(error, "error");
              })
              .finally(() => {
                busyRef.current = false;
                setBusy(false);
              });
          },
        });
      };

      const currentWorkCount = workingChangeCount(repo.changes);
      if (needsConfirmForStep(step, direction, originHead, currentWorkCount)) {
        openConfirm();
        return;
      }

      busyRef.current = true;
      setBusy(true);
      void repo
        .stepMergeHistory(targetOid, direction)
        .then((outcome) => {
          if (outcome.status === "needsConfirmation") {
            openConfirm();
            return;
          }
          showInverseToast();
        })
        .catch((error: unknown) => {
          useUi.getState().showToast(error, "error");
        })
        .finally(() => {
          busyRef.current = false;
          setBusy(false);
        });
    },
    [],
  );

  const runMergeBack = useCallback(() => {
    if (!view.canBack || !view.backStep) return;
    executeStep(view.backStep, MergeStepDirection.Back);
  }, [executeStep, view.backStep, view.canBack]);

  const runMergeForward = useCallback(() => {
    if (!view.canForward || !view.forwardStep) return;
    executeStep(view.forwardStep, MergeStepDirection.Forward);
  }, [executeStep, view.canForward, view.forwardStep]);

  const jumpToStep = useCallback(
    (step: MergeHistoryStep, isActive: boolean) => {
      executeStep(step, isActive ? MergeStepDirection.Back : MergeStepDirection.Forward);
    },
    [executeStep],
  );

  return { view, busy, runMergeBack, runMergeForward, jumpToStep };
}
