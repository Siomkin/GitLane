// Pure view-model derivation for the unified Recover + Local Merge History
// popover (Variant D): trigger dot/tooltip, Back/Forward button states and
// tooltips, step rows, and confirmation routing.

import {
  MergeStepDirection,
  MergeStepStatus,
  type MergeHistory,
  type MergeHistoryStep,
  type RepoSummary,
} from "@/lib/api";
import { i18n } from "@/lib/i18n";

export interface MergeHistoryRowView {
  key: string;
  step: MergeHistoryStep;
  branch: string;
  isActive: boolean;
  direction: MergeStepDirection;
  targetOid: string;
  targetShort: string;
  actionable: boolean;
  unavailableReason: string | null;
}

export interface MergeHistoryView {
  branch: string | null;
  steps: MergeHistoryRowView[];
  truncated: boolean;
  error: string | null;
  emptyMessage: string | null;
  hasActionableStep: boolean;
  canBack: boolean;
  canForward: boolean;
  backStep: MergeHistoryStep | null;
  forwardStep: MergeHistoryStep | null;
  backTooltip: string;
  forwardTooltip: string;
  triggerTitle: string;
}

export interface MergeHistoryViewInput {
  summary: RepoSummary | null;
  mergeHistory: MergeHistory | null;
  mergeHistoryError: string | null;
  hasOperation: boolean;
  loading: boolean;
}

export function needsConfirmForStep(
  step: MergeHistoryStep,
  direction: MergeStepDirection,
  headOid: string | null,
  hasTrackedChanges: boolean,
): boolean {
  if (hasTrackedChanges || !headOid) return true;
  if (direction === MergeStepDirection.Back) {
    return headOid !== step.afterOid;
  }
  return headOid !== step.beforeOid;
}

function historyForSummary(
  summary: RepoSummary | null,
  mergeHistory: MergeHistory | null,
): MergeHistory | null {
  if (!summary || !mergeHistory) return null;
  if (mergeHistory.branch !== summary.headBranch || mergeHistory.headOid !== summary.headOid) {
    return null;
  }
  return mergeHistory;
}

function disabledReason(
  input: MergeHistoryViewInput,
  matchingHistory: MergeHistory | null,
  direction: MergeStepDirection,
): string {
  const { summary, mergeHistoryError, hasOperation } = input;
  if (!summary) return i18n.t("chrome:mergeHistory.disabled.noRepo");
  if (hasOperation) return i18n.t("chrome:mergeHistory.disabled.inConflict");
  if (!summary.headOid) return i18n.t("chrome:mergeHistory.disabled.unborn");
  if (!summary.headBranch) return i18n.t("chrome:mergeHistory.disabled.detached");
  if (mergeHistoryError && !matchingHistory) {
    return i18n.t("chrome:mergeHistory.disabled.readError");
  }
  if (direction === MergeStepDirection.Forward && matchingHistory?.forwardBlockedByGc) {
    return i18n.t("chrome:mergeHistory.disabled.gcMissing");
  }
  return i18n.t(
    direction === MergeStepDirection.Back
      ? "chrome:mergeHistory.disabled.noBack"
      : "chrome:mergeHistory.disabled.noForward",
    { branch: summary.headBranch },
  );
}

export function deriveMergeHistoryView(input: MergeHistoryViewInput): MergeHistoryView {
  const { summary, mergeHistory, mergeHistoryError, hasOperation, loading } = input;
  const branch = summary?.headBranch ?? null;
  const blocked = !summary || !summary.headOid || !branch || hasOperation;
  const matchingHistory = blocked ? null : historyForSummary(summary, mergeHistory);

  const backStep =
    matchingHistory && matchingHistory.backIndex !== null
      ? (matchingHistory.steps[matchingHistory.backIndex] ?? null)
      : null;
  const forwardStep =
    matchingHistory && matchingHistory.forwardIndex !== null
      ? (matchingHistory.steps[matchingHistory.forwardIndex] ?? null)
      : null;

  const canBack = !loading && backStep !== null && backStep.beforeAvailable;
  const canForward = !loading && forwardStep !== null && forwardStep.afterAvailable;

  const backTooltip = canBack && backStep && branch
    ? i18n.t("chrome:mergeHistory.backTooltip", {
        source: backStep.source,
        branch,
        shortOid: backStep.beforeShort,
      })
    : disabledReason(input, matchingHistory, MergeStepDirection.Back);

  const forwardTooltip = canForward && forwardStep && branch
    ? i18n.t("chrome:mergeHistory.forwardTooltip", {
        source: forwardStep.source,
        branch,
        shortOid: forwardStep.afterShort,
      })
    : disabledReason(input, matchingHistory, MergeStepDirection.Forward);

  const rows: MergeHistoryRowView[] =
    matchingHistory && branch
      ? matchingHistory.steps.map((step, index) => {
          const isActive = step.status === MergeStepStatus.Active;
          const direction = isActive ? MergeStepDirection.Back : MergeStepDirection.Forward;
          const targetOid = isActive ? step.beforeOid : step.afterOid;
          const targetShort = isActive ? step.beforeShort : step.afterShort;
          const actionable = isActive ? step.beforeAvailable : step.afterAvailable;
          const unavailableReason = actionable
            ? null
            : i18n.t("chrome:mergeHistory.row.missingCommit", { shortOid: targetShort });
          return {
            key: `${index}-${step.beforeOid}-${step.afterOid}-${step.timestamp}`,
            step,
            branch,
            isActive,
            direction,
            targetOid,
            targetShort,
            actionable,
            unavailableReason,
          };
        })
      : [];

  let emptyMessage: string | null = null;
  if (rows.length === 0) {
    if (hasOperation) emptyMessage = i18n.t("chrome:mergeHistory.disabled.inConflict");
    else if (summary && !summary.headOid) emptyMessage = i18n.t("chrome:mergeHistory.disabled.unborn");
    else if (summary && !branch) emptyMessage = i18n.t("chrome:mergeHistory.disabled.detached");
    else if (mergeHistoryError && !matchingHistory) emptyMessage = i18n.t("chrome:mergeHistory.disabled.readError");
    else if (branch) emptyMessage = i18n.t("chrome:mergeHistory.empty", { branch });
  }

  const hasActionableStep = canBack || canForward;
  const triggerTitle = hasActionableStep
    ? i18n.t("chrome:mergeHistory.triggerWithAction", {
        action: canBack ? backTooltip : forwardTooltip,
      })
    : i18n.t("chrome:actionBar.recover");

  return {
    branch,
    steps: rows,
    truncated: !!matchingHistory?.truncated,
    error: mergeHistoryError,
    emptyMessage,
    hasActionableStep,
    canBack,
    canForward,
    backStep,
    forwardStep,
    backTooltip,
    forwardTooltip,
    triggerTitle,
  };
}
