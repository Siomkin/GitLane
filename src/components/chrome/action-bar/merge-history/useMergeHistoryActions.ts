import { useCallback, useRef, useState } from "react";
import { MergeStepDirection, type MergeHistoryStep } from "@/lib/api";
import { hasTrackedWorkingChanges } from "@/lib/changeSummary";
import { i18n, localized } from "@/lib/i18n";
import { previewConfirm } from "@/components/chrome/overlays/menus/previewConfirm";
import { useNotifications } from "@/store/notifications";
import { useRepo } from "@/store/repo";
import { openIntent, publishedRepoSession } from "@/store/repoRequests";
import { useUi } from "@/store/ui";
import { deriveMergeHistoryView, needsConfirmForStep, type MergeHistoryView } from "./model";

export interface MergeHistoryActions {
  view: MergeHistoryView;
  busy: boolean;
  runMergeBack: () => void;
  runMergeForward: () => void;
  jumpToStep: (step: MergeHistoryStep, isActive: boolean) => void;
}

interface StepPrecondition {
  repoPath: string;
  session: number;
  branch: string;
  headOid: string;
}

export function useMergeHistoryActions(): MergeHistoryActions {
  const summary = useRepo((s) => s.summary);
  const mergeHistory = useRepo((s) => s.mergeHistory);
  const mergeHistoryError = useRepo((s) => s.mergeHistoryError);
  const operation = useRepo((s) => s.operation);
  const loading = useRepo((s) => s.loading);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const view = deriveMergeHistoryView({
    summary,
    mergeHistory,
    mergeHistoryError,
    hasOperation: !!operation,
    loading,
  });

  const executeStep = useCallback(
    (
      step: MergeHistoryStep,
      direction: MergeStepDirection,
      precondition?: StepPrecondition,
    ) => {
      const repo = useRepo.getState();
      const active = repo.summary;
      const branch = active?.headBranch;
      if (!active || !branch || !active.headOid || repo.operation || busyRef.current) return;
      const originPath = active.path;
      const originHead = active.headOid;
      const originIntent = openIntent.current();
      const originSession = publishedRepoSession.current();
      if (
        precondition &&
        (originPath !== precondition.repoPath ||
          !publishedRepoSession.isCurrent(precondition.session) ||
          branch !== precondition.branch ||
          originHead !== precondition.headOid)
      ) {
        return;
      }

      const targetOid = direction === MergeStepDirection.Back ? step.beforeOid : step.afterOid;
      const targetShort =
        direction === MergeStepDirection.Back ? step.beforeShort : step.afterShort;
      const inverseDirection =
        direction === MergeStepDirection.Back
          ? MergeStepDirection.Forward
          : MergeStepDirection.Back;

      const isSameOriginSession = () => {
        const current = useRepo.getState();
        return (
          current.summary?.path === originPath &&
          publishedRepoSession.isCurrent(originSession)
        );
      };

      const isOriginStillActive = () => {
        const current = useRepo.getState();
        return (
          openIntent.isCurrent(originIntent) &&
          publishedRepoSession.isCurrent(originSession) &&
          current.summary?.path === originPath &&
          current.summary?.headBranch === branch &&
          current.summary?.headOid === originHead &&
          !current.operation
        );
      };

      const showInverseToast = () => {
        if (!isSameOriginSession()) return;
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
                const current = useRepo.getState();
                if (
                  current.summary?.path !== originPath ||
                  !publishedRepoSession.isCurrent(originSession)
                ) {
                  return;
                }
                if (current.operation) {
                  useUi.getState().showToast(i18n.t("chrome:mergeHistory.disabled.inConflict"), "error");
                  return;
                }
                if (
                  current.summary?.headBranch !== branch ||
                  current.summary?.headOid !== targetOid
                ) {
                  useUi.getState().showToast(i18n.t("navigation:menus.common.staleHeadToast"), "error");
                  return;
                }
                executeStep(step, inverseDirection, {
                  repoPath: originPath,
                  session: originSession,
                  branch,
                  headOid: targetOid,
                });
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
            const current = useRepo.getState();
            if (current.operation) {
              useUi.getState().showToast(i18n.t("chrome:mergeHistory.disabled.inConflict"), "error");
              return;
            }
            if (!preview.expectedState) {
              useUi.getState().showToast(i18n.t("navigation:menus.common.staleHeadToast"), "error");
              return;
            }
            busyRef.current = true;
            setBusy(true);
            void current
              .stepMergeHistory(preview.targetOid, direction, preview.expectedState)
              .then((outcome) => {
                if (outcome.status === "applied") showInverseToast();
              })
              .catch((error: unknown) => {
                if (isSameOriginSession()) useUi.getState().showToast(error, "error");
              })
              .finally(() => {
                busyRef.current = false;
                setBusy(false);
              });
          },
        });
      };

      const hasTrackedChanges = hasTrackedWorkingChanges(repo.changes);
      if (needsConfirmForStep(step, direction, originHead, hasTrackedChanges)) {
        openConfirm();
        return;
      }

      busyRef.current = true;
      setBusy(true);
      void repo
        .stepMergeHistory(targetOid, direction)
        .then((outcome) => {
          if (outcome.status === "needsConfirmation") {
            if (!isOriginStillActive()) return;
            openConfirm();
            return;
          }
          showInverseToast();
        })
        .catch((error: unknown) => {
          if (isSameOriginSession()) useUi.getState().showToast(error, "error");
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
