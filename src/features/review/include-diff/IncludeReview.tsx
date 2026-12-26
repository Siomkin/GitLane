import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Difference } from "@/lib/api";
import { fileWriteGuard } from "@/lib/advancedRepoState";
import { cn } from "@/lib/cn";
import { localized, t as i18nT } from "@/lib/i18n";
import { isMac } from "@/lib/platform";
import {
  matchesEvent,
  keyCodeOf,
  SHORTCUTS,
  ShortcutId,
} from "@/lib/shortcuts";
import { DiffWhitespace, focusRing } from "@/lib/ui";
import { useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { selectFileGuarded as selectFile } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { ChangeSource } from "@/store/repo/types";
import { useUi } from "@/store/ui";
import { TrashIcon } from "@/components/ui/icons";
import { TriStateCheckbox } from "@/components/ui/TriStateCheckbox";
import { includeRows } from "@/features/review/working-rows/includeList";
import { BinaryDiff } from "@/features/review/diff-view/BinaryDiff";
import {
  canHandleDifferenceShortcut,
  resolveFocusTarget,
  useDifferenceNavShortcut,
} from "@/features/review/diff-hunk-nav";
import { emptyDiffNotice } from "@/features/review/diff-view/model/diffRows";
import { EmptyDiff } from "@/features/review/diff-view/EmptyDiff";
import { ReviewHeader, type DiffMode } from "@/features/review/header/ReviewHeader";
import { headSide, workingTreeSide } from "@/features/review/diff-view/model/reviewSideLabels";
import { ReviewStatusFooter } from "@/features/review/ReviewStatusFooter";
import type { HunkControls } from "@/features/review/diff-view/rows/DiffChromeRow";
import { SplitDiff, type DiffGutter } from "@/features/review/diff-view/SplitDiff";
import { UnifiedDiff } from "@/features/review/diff-view/UnifiedDiff";
import { workSurface } from "@/features/review/reviewSurface";
import { IncludeToolbar } from "./IncludeToolbar";
import {
  countsLabel,
  DifferenceEdge,
  differenceCounts,
  differenceStartingAt,
  filePosition,
  hunkTarget,
  navigationTargets,
  neighbourFile,
  revertUnavailableReason,
  stepDifference,
  wholeFileReason,
} from "./includeDiffModel";
import { useFileDifferences } from "./useFileDifferences";

type Nav = {
  /** The landing key (file + display mode) this position belongs to. */
  key: string;
  index: number | null;
  edge: DifferenceEdge | null;
  /** Grows with every navigation, so a refresh never scrolls but a step does. */
  requestId: number;
};

const FILE_NAV = SHORTCUTS.find((s) => s.id === ShortcutId.DiffFileNav);

/** The Include view of one working-tree file: its HEAD-to-working-tree diff with
 * a checkbox per difference (stage / unstage exactly those lines) and a revert
 * on excluded ones, plus difference and file navigation. */
export function IncludeReview({
  path,
  mode,
  onModeChange,
  onBack,
}: {
  path: string;
  mode: DiffMode;
  onModeChange: (mode: DiffMode) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation("review");
  const repoPath = useRepo((s) => s.summary?.path ?? null);
  const headOid = useRepo((s) => s.summary?.headOid ?? null);
  const changes = useRepo((s) => s.changes);
  const applyLineRange = useRepo((s) => s.applyLineRange);
  const revertLineRange = useRepo((s) => s.revertLineRange);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const diffWhitespace = useUi((s) => s.diffWhitespace);
  const wholeFile = useUi((s) => s.diffWholeFile);
  const openInlineDiffEdit = useRepo((s) => s.openInlineDiffEdit);
  const remote = useIsRemoteRepo();
  const { data, error, loading } = useFileDifferences(repoPath, path, changes, wholeFile, diffWhitespace);
  const rows = useMemo(() => includeRows(changes), [changes]);
  const order = useMemo(() => rows.map((r) => r.path), [rows]);
  const [busy, setBusy] = useState(false);
  const landingKeyOf = (target: string) => [repoPath, target, wholeFile, diffWhitespace].join("\0");
  const landingKey = landingKeyOf(path);
  const [nav, setNav] = useState<Nav>({ key: landingKey, index: null, edge: DifferenceEdge.First, requestId: 1 });
  const [prevLandingKey, setPrevLandingKey] = useState(landingKey);
  // Another file or display mode lands on its first difference, unless
  // `openFile` already chose where. Adjusted during render so a stale position
  // is never painted.
  if (prevLandingKey !== landingKey) {
    setPrevLandingKey(landingKey);
    if (nav.key !== landingKey) {
      setNav({ key: landingKey, index: null, edge: DifferenceEdge.First, requestId: nav.requestId + 1 });
    }
  }

  const differences = data?.differences ?? [];
  const targets = useMemo(() => navigationTargets(data), [data]);
  const last = targets.length - 1;
  const here = nav.key === landingKey && last >= 0;
  // Fix the position to a number once the file's targets are known, and to the
  // last one when a refresh leaves fewer, so later refreshes cannot move it.
  // With no targets (also a failed read) the position is kept.
  if (here && (nav.edge !== null || (nav.index ?? 0) > last)) {
    setNav({ ...nav, index: nav.edge === DifferenceEdge.First ? 0 : last, edge: null });
  }
  const index = here ? nav.index : null;

  const run = (write: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    void write().finally(() => setBusy(false));
  };

  const openFile = (target: string, edge: DifferenceEdge) => {
    const source =
      rows.find((r) => r.path === target)?.source === ChangeSource.Staged
        ? ChangeSource.Staged
        : ChangeSource.Unstaged;
    setNav({ key: landingKeyOf(target), index: null, edge, requestId: nav.requestId + 1 });
    void selectFile(target, source);
  };
  const onFile = (step: 1 | -1) => {
    const target = neighbourFile(order, path, step);
    if (target) openFile(target, DifferenceEdge.First);
  };
  const onDifference = (step: 1 | -1) => {
    const next = stepDifference(targets.length, index, step);
    if (next.kind === "here") {
      setNav({ key: landingKey, index: next.index, edge: null, requestId: nav.requestId + 1 });
      return;
    }
    const target = neighbourFile(order, path, step);
    if (target) openFile(target, next.edge);
  };

  useDifferenceNavShortcut(onDifference, true);

  const handleFileNavKey = useEffectEvent((e: KeyboardEvent) => {
    if (!canHandleDifferenceShortcut(e)) return;
    if (FILE_NAV && matchesEvent(FILE_NAV, e, isMac)) {
      e.preventDefault();
      onFile(keyCodeOf(e) === "ArrowLeft" ? -1 : 1);
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", handleFileNavKey);
    return () => window.removeEventListener("keydown", handleFileNavKey);
  }, []);

  const toggle = (d: Difference) => {
    const unstage = d.inclusion === "included";
    const ranges = unstage ? d.unstage : d.stage;
    if (ranges.length > 0) run(() => applyLineRange(path, unstage, ranges));
  };
  const revert = (d: Difference) =>
    requestConfirm({
      title: localized("review:include.revertTitle"),
      message: localized("review:include.revertMessage"),
      confirmLabel: localized("review:include.revertConfirm"),
      danger: true,
      onConfirm: () => run(() => revertLineRange(path, d.stage)),
    });

  const hunkControls: HunkControls = (hunkIndex) => {
    const target = hunkTarget(differences, hunkIndex);
    if (!target) return null;
    const { unstage, ranges } = target;
    return {
      mode: unstage ? "unstage" : "stage",
      onClick: () => run(() => applyLineRange(path, unstage, ranges)),
      disabledReason: target.stuck ? t("include.useStagingView") : null,
      onDiscard: unstage
        ? undefined
        : () =>
            requestConfirm({
              title: localized("review:diff.discardHunkTitle"),
              message: localized("review:diff.discardHunkMessage"),
              confirmLabel: localized("review:include.revertConfirm"),
              danger: true,
              onConfirm: () => run(() => revertLineRange(path, ranges)),
            }),
      discardDisabledReason: target.partlyStaged ? t("include.discardHunkPartlyStaged") : null,
    };
  };

  const gutter: DiffGutter = (hunkIndex, lineIndexes) => {
    const at = differenceStartingAt(differences, hunkIndex, lineIndexes);
    if (at < 0) return null;
    const d = differences[at];
    const checked = d.inclusion === "included" ? true : d.inclusion === "partial" ? "mixed" : false;
    const stuck = (checked === true ? d.unstage : d.stage).length === 0;
    const revertReason = revertUnavailableReason(d);
    return (
      <span className="flex items-center gap-1">
        <TriStateCheckbox
          checked={checked}
          label={checked === true ? t("include.excludeDifference") : t("include.includeDifference")}
          onChange={() => toggle(d)}
          disabledReason={
            busy ? t("include.applyingLastChange") : stuck ? t("include.useStagingView") : null
          }
        />
        <button
          type="button"
          aria-label={t("include.revertDifference")}
          title={revertReason ?? t("include.revertDifference")}
          disabled={busy || !!revertReason}
          onClick={() => revert(d)}
          className={cn(
            "rounded p-0.5 text-neutral-500 hover:text-red-600 disabled:cursor-not-allowed disabled:text-neutral-300 dark:text-neutral-400 dark:hover:text-red-400 dark:disabled:text-neutral-600",
            focusRing,
          )}
        >
          <TrashIcon className="h-3 w-3" />
        </button>
      </span>
    );
  };

  const diff = data?.diff ?? null;
  const position = filePosition(order, path);
  const changeFile = [...changes.unstaged, ...changes.staged].find((f) => f.path === path);
  const editReason = !diff
    ? t("include.editDisabledLoading")
    : remote
      ? i18nT("errors:files.remoteReadOnly")
      : diff.binary
        ? t("include.editDisabledBinary")
        : diff.status === "D"
          ? t("include.editDisabledDeleted")
          : null;
  const openInEditor = diff && !diff.binary ? () => void openInlineDiffEdit(path, "head") : undefined;
  const guard = fileWriteGuard(changeFile, changes);
  const reason = guard ?? (diff ? wholeFileReason(diff, differences, diffWhitespace) : null);
  // Asked for the whole file but the backend fell back to hunks (too long).
  const tooLong = wholeFile && !!data && !data.wholeFile && diff?.status !== "U";
  const showingWhole = !!data?.wholeFile;
  const surface = workSurface(ChangeSource.Unstaged);
  const focus = resolveFocusTarget(targets, index, nav.requestId);
  // A hunk can hold several differences; without any, the targets are the hunks.
  const focusLabel =
    index !== null && differences.length > 0
      ? t("diff.differencePosition", { current: index + 1, total: targets.length })
      : undefined;

  return (
    <main className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800">
      <ReviewHeader
        file={diff}
        mode={mode}
        onModeChange={onModeChange}
        markdown={false}
        mdView="code"
        onMdViewChange={() => {}}
        onBack={onBack}
        inline
        onEdit={openInEditor}
        editDisabled={!!editReason}
        editDisabledReason={editReason}
      />
      <IncludeToolbar
        position={position}
        counts={countsLabel(differenceCounts(differences))}
        onDifference={onDifference}
        onFile={onFile}
        canPrevFile={position.index > 0}
        canNextFile={position.index >= 0 && position.index < position.total - 1}
      />
      {loading ? (
        <EmptyDiff title={t("workspace.loadingDiff")} />
      ) : error ? (
        <EmptyDiff title={t("include.loadDiffError", { error })} />
      ) : !diff ? (
        <EmptyDiff title={t("workspace.selectFile")} />
      ) : diff.binary ? (
        <BinaryDiff
          diff={diff}
          className="min-h-0 flex-1 overflow-auto"
          contextSource={ChangeSource.Unstaged}
        />
      ) : diff.hunks.length === 0 ? (
        <EmptyDiff
          title={
            diff.whitespaceOnly
              ? emptyDiffNotice(diff.status, true)
              : t("include.noDiffFromHead")
          }
        />
      ) : mode === "split" ? (
        <SplitDiff
          file={diff}
          hunkAction={null}
          surface={surface}
          gutter={reason ? undefined : gutter}
          hunkControls={reason ? undefined : hunkControls}
          focus={focus}
          focusLabel={focusLabel}
          hideHunkHeaders={showingWhole}
          dimContext={showingWhole}
          repoPath={repoPath}
          contextSource={ChangeSource.Unstaged}
          sideLabels={[headSide(headOid), workingTreeSide()]}
        />
      ) : (
        <UnifiedDiff
          file={diff}
          hunkAction={null}
          surface={surface}
          gutter={reason ? undefined : gutter}
          hunkControls={reason ? undefined : hunkControls}
          focus={focus}
          focusLabel={focusLabel}
          hideHunkHeaders={showingWhole}
          dimContext={showingWhole}
          repoPath={repoPath}
          contextSource={ChangeSource.Unstaged}
        />
      )}
      <ReviewStatusFooter
        notices={[
          tooLong && t("include.tooLongNotice"),
          reason,
          diff?.truncated && diff.hunks.length > 0 && t("diff.truncatedDefault"),
        ]}
        whitespaceIgnored={
          !guard && diffWhitespace !== DiffWhitespace.None && !!diff && !diff.binary && diff.hunks.length > 0
        }
      />
    </main>
  );
}
