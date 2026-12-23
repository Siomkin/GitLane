import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { CommitNode, StashEntry } from "@/lib/api";
import { StashIcon } from "@/components/ui/icons";
import { summarizeFiles } from "@/lib/changeSummary";
import { cn } from "@/lib/cn";
import { fullCommitMessage, splitCommitMessage } from "@/lib/commitMessage";
import { formatUnixDate } from "@/lib/i18n/format";
import { parentInspectLabel, inspectParentRangeFromGraph } from "@/lib/inspectParent";
import { useCenterView } from "@/hooks/useCenterView";
import { activeCommittedFilePath } from "@/store/centerView";
import { toggleCommitFileGuarded } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { useUi, fileMenuOf, FileMenuKind, MenuKind } from "@/store/ui";
import { CommitBody } from "./CommitBody";
import { CommitPeople, PersonAvatar } from "./CommitPeople";
import { ChangeTypeCounts } from "@/features/changes/ChangeTypeCounts";
import { ChangedFileList, FileFilterField, useFileFilter } from "@/features/changes/file-list";
import { WorkingDisplayPopover } from "@/features/changes/file-list/WorkingDisplayPopover";
import { sortForView } from "@/features/changes/working-inspector/model/workingChangesModel";
import { SearchIcon } from "@/components/ui/icons";
import { canRestoreCommittedFile } from "@/features/changes/file-menu/committedFileMenu";
import { useInspectorCommit } from "./useInspectorCommit";
import { ChangeSource } from "@/store/repoTypes";

/** Inspector for a selected commit — metadata, the (collapsible) message,
 * author block, and the list of changed files with a "review all" entry. */
export function CommitInspector() {
  const { t } = useTranslation("changes");
  const commitFiles = useRepo((state) => state.commitFiles);
  const selectedFile = useRepo((state) => state.selectedFile);
  const inspectParentIndex = useRepo((state) => state.inspectParentIndex);
  const graph = useRepo((state) => state.graph);
  const compareRange = useRepo((state) => state.compareRange);
  const amendHeadMessage = useRepo((state) => state.amendHeadMessage);
  const openStackedReview = useUi((state) => state.openStackedReview);
  const openMenu = useUi((s) => s.openMenu);
  const requestEditCommitMessage = useUi((state) => state.requestEditCommitMessage);
  const fileMenu = useUi(fileMenuOf);
  const showToast = useUi((state) => state.showToast);
  const view = useUi((state) => state.fileListView);
  const setView = useUi((state) => state.setFileListView);
  const sort = useUi((state) => state.fileListSort);
  const setSort = useUi((state) => state.setFileListSort);
  // The selected commit/stash identity is shared with the header's identity +
  // Checkout bar (`CommitCheckoutBar`), which renders the SHA pill and Checkout.
  const { selected, selectedStash, selectedOid, selectedShortLabel, selectedTitle, selectedBody, canEditMessage } =
    useInspectorCommit();
  const filter = useFileFilter(commitFiles, selectedOid);
  const filtering = !!filter.matchQuery;
  const displayFiles = useMemo(
    () => sortForView(filter.filtered, view, sort),
    [filter.filtered, view, sort],
  );
  const centerView = useCenterView();
  const activePath = activeCommittedFilePath(centerView, selectedFile);
  const cursorPath = selectedFile?.source === ChangeSource.Commit ? selectedFile.path : null;

  if (!selectedOid) {
    return (
      <div className="grid min-h-[220px] place-content-center gap-1.5 px-6 text-center">
        <h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-100">{t("commitInspector.emptyTitle")}</h3>
        <p className="mx-auto max-w-[340px] text-xs leading-normal text-neutral-400">
          {t("commitInspector.emptyDescription")}
        </p>
      </div>
    );
  }

  const reviewTitle = t("commitInspector.reviewTitle", {
    count: commitFiles.length,
    label: selectedShortLabel,
  });
  const editMessage = () => {
    if (!selected) return;
    requestEditCommitMessage({
      message: t("commitInspector.unpushedNotice"),
      defaultValue: fullCommitMessage(selected.summary, selected.body),
      onSubmit: (value) => {
        const next = splitCommitMessage(value);
        void amendHeadMessage(next.summary, next.description).catch((error) =>
          showToast(error, "error"),
        );
      },
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto pb-5 pt-4">
      <div className="px-2">
        <div
          onDoubleClick={canEditMessage ? editMessage : undefined}
          title={canEditMessage ? t("commitInspector.doubleClickToEdit") : undefined}
          className={canEditMessage ? "cursor-text rounded-lg -m-1 p-1 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]" : undefined}
        >
          <h1 className="text-[19px] font-semibold leading-snug text-neutral-800 dark:text-neutral-100 text-pretty">
            {selectedTitle}
          </h1>
          {selectedBody && <CommitBody key={selectedOid} body={selectedBody} />}
        </div>
      </div>

      <div className="px-2">
        {selected ? <CommitMeta commit={selected} /> : <StashMeta stash={selectedStash!} />}
      </div>

      <div className="mx-2 h-px bg-black/5 dark:bg-white/5" />

      <div className="flex items-center gap-2 px-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {filtering ? t("commitInspector.matchingFiles") : t("commitInspector.changedFiles")}
          {commitFiles.length > 0 && (
            <>
              {" ("}
              <span className="font-mono normal-case tracking-normal">
                {filtering
                  ? `${filter.filtered.length} / ${commitFiles.length}`
                  : commitFiles.length}
              </span>
              {")"}
            </>
          )}
        </span>
        {commitFiles.length > 0 && !filter.open && (
          <button
            type="button"
            title={t("commitInspector.filterFiles")}
            aria-label={t("commitInspector.filterFiles")}
            onClick={filter.openFilter}
            className="grid h-6 w-6 place-items-center rounded-md text-neutral-400 hover:bg-black/[0.05] hover:text-neutral-600 dark:hover:bg-white/[0.06] dark:hover:text-neutral-300"
          >
            <SearchIcon className="h-[15px] w-[15px]" />
          </button>
        )}
        {commitFiles.length > 0 && (
          <button type="button"
            className="ml-auto text-xs font-medium text-[color:var(--accent)] hover:underline"
            onClick={() => {
              const range = inspectParentRangeFromGraph(graph, selectedOid, inspectParentIndex);
              if (range) compareRange(range.base, range.head, reviewTitle);
              else openStackedReview(selectedOid, reviewTitle);
            }}
          >
            {t("commitInspector.reviewAll")}
          </button>
        )}
      </div>
      {filter.open && (
        <FileFilterField
          query={filter.query}
          onQuery={filter.setQuery}
          onClose={filter.close}
        />
      )}
      {commitFiles.length > 0 && (
        <div className="flex items-center justify-between px-2">
          <ChangeTypeCounts summary={summarizeFiles(filter.filtered)} />
          <WorkingDisplayPopover
            view={view}
            sort={sort}
            onViewChange={setView}
            onSortChange={setSort}
          />
        </div>
      )}
      {commitFiles.length === 0 ? (
        <div className="px-2 py-1 text-[13px] text-neutral-400">{t("commitInspector.noFileList")}</div>
      ) : filtering && filter.filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-2 pt-10 text-center">
          <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
            {t("commitInspector.noMatchBefore")}
            <span className="font-mono text-neutral-700 dark:text-neutral-200">{filter.query.trim()}</span>
            {t("commitInspector.noMatchAfter")}
          </span>
          <button
            type="button"
            onClick={filter.close}
            className="text-xs font-medium text-[color:var(--accent)] hover:underline"
          >
            {t("commitInspector.clearFilter")}
          </button>
        </div>
      ) : (
        <ChangedFileList
          files={displayFiles}
          forceExpanded={filtering}
          highlight={filter.matchQuery}
          view={view}
          activePath={activePath}
          cursorPath={cursorPath}
          menuActivePath={fileMenu?.kind !== FileMenuKind.Working ? fileMenu?.path ?? null : null}
          onSelect={(path) => void toggleCommitFileGuarded(path)}
          onContextMenu={(path, e) => {
            e.preventDefault();
            const file = commitFiles.find((entry) => entry.path === path);
            openMenu({ kind: MenuKind.File, state: {
              kind: FileMenuKind.Committed,
              x: e.clientX,
              y: e.clientY,
              path,
              ...(selectedOid && canRestoreCommittedFile(file, selectedOid)
                ? { restore: { commitOid: selectedOid } }
                : {}),
            } });
          }}
          onDirContextMenu={(dirPath, e) => {
            e.preventDefault();
            openMenu({ kind: MenuKind.File, state: { kind: FileMenuKind.Directory, x: e.clientX, y: e.clientY, path: dirPath, working: false } });
          }}
        />
      )}
    </div>
  );
}

function StashMeta({ stash }: { stash: StashEntry }) {
  const { t } = useTranslation("changes");
  const base = stash.baseOid?.slice(0, 7) ?? t("commitInspector.unknownBase");

  return (
    <div className="flex items-start gap-3 rounded-xl bg-amber-500/[0.07] p-3 dark:bg-amber-400/[0.08]">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-500 text-white dark:bg-amber-400 dark:text-neutral-950">
        <StashIcon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
          {t("commitInspector.stashTitle")}
        </div>
        <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">{stash.oid}</div>
      </div>
      <div className="ml-auto shrink-0 text-right text-[11px] text-neutral-400">
        <div>{t("commitInspector.base")}</div>
        <div className="font-mono">{base}</div>
      </div>
    </div>
  );
}

function CommitMeta({ commit }: { commit: CommitNode }) {
  const { t } = useTranslation("changes");
  const date = formatUnixDate(commit.timestamp, "dateTime");
  const overrides = useUi((state) => state.identityColors);
  const mergeParents = commit.parents.length > 1;

  return (
    <div className="rounded-xl bg-black/[0.03] p-3 dark:bg-white/[0.04]">
      <div className="flex items-start gap-3">
        <PersonAvatar
          person={{ name: commit.authorName, email: commit.authorEmail }}
          overrides={overrides}
          className="h-9 w-9 text-xs"
          iconClassName="h-5 w-5"
        />
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
            {commit.authorName}
          </div>
          <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">{commit.authorEmail}</div>
          <div className="mt-0.5 text-xs text-neutral-400">{t("commitInspector.authored", { date })}</div>
        </div>
        {!mergeParents && (
          <div className="ml-auto shrink-0 text-right text-[11px] text-neutral-400">
            <div>{t("commitInspector.parent")}</div>
            <div className="font-mono">{commit.parents[0]?.slice(0, 7) ?? t("commitInspector.root")}</div>
          </div>
        )}
      </div>
      {mergeParents && <MergeParentPicker commit={commit} />}
      <CommitPeople body={commit.body} />
    </div>
  );
}

const parentBtn = (active: boolean) =>
  cn(
    "max-w-full truncate rounded-md px-2 py-0.5 font-mono text-[11px]",
    active
      ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
      : "text-neutral-500 dark:text-neutral-400",
  );

function MergeParentPicker({ commit }: { commit: CommitNode }) {
  const { t } = useTranslation("changes");
  const inspectParentIndex = useRepo((state) => state.inspectParentIndex);
  const setInspectParentIndex = useRepo((state) => state.setInspectParentIndex);
  const branches = useRepo((state) => state.branches);
  const graph = useRepo((state) => state.graph);

  return (
    <div className="mt-2.5">
      <div className="mb-1 text-[11px] text-neutral-400">{t("commitInspector.diffAgainstParent")}</div>
      <div
        role="group"
        aria-label={t("commitInspector.diffAgainstParent")}
        className="flex flex-wrap gap-0.5 rounded-lg bg-black/[0.06] p-0.5 dark:bg-white/[0.06]"
      >
        {commit.parents.map((oid, index) => {
          const parentNode = graph?.commits.find((node) => node.id === oid);
          const label = parentInspectLabel(oid, branches, parentNode?.refs ?? []);
          return (
            <button
              key={`${index}:${oid}`}
              type="button"
              aria-pressed={inspectParentIndex === index}
              title={label}
              className={parentBtn(inspectParentIndex === index)}
              onClick={() => void setInspectParentIndex(index)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
