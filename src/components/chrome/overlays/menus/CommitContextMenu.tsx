import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import { fullCommitMessage, splitCommitMessage } from "@/lib/commitMessage";
import { openExternalUrl } from "@/lib/openExternal";
import { ShortcutId } from "@/lib/shortcuts";
import { scopeFromSelection } from "@/features/agents/ai-actions";
import {
  BranchIcon,
  CheckIcon,
  CompareIcon,
  CopyIcon,
  ExternalLinkIcon,
  HashIcon,
  PlusIcon,
  SparkleIcon,
  WarningIcon,
} from "@/components/ui/icons";
import { openCompareGuarded as openCompare } from "@/store/guardedExits";
import { useRepo } from "@/store/repo";
import { buildCommitBatchPlan } from "@/store/selection";
import { useUi, commitMenuOf, type AiActionsRequest } from "@/store/ui";
import { MenuPanel, useBranchOp, type MenuItem } from "@/components/chrome/overlays/shared";
import { deriveCommitContextMenuPolicy } from "./commitContextMenuPolicy";
import { squashMenuItems } from "./squashMenu";
import { resetSubmenu } from "./resetSubmenu";
import { promptAnnotatedTag, promptCreateWorktree, promptNewBranchWorktree } from "./prompts";
import { confirmRebase } from "./rebaseConfirm";
import { confirmRevert } from "./revertConfirm";
import { menuAction } from "./menuAction";

export function CommitContextMenu() {
  const { t } = useTranslation("navigation");
  const menu = useUi(commitMenuOf);
  const close = useUi((s) => s.closeOverlays);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const requestPrompt = useUi((s) => s.requestPrompt);
  const requestEditCommitMessage = useUi((s) => s.requestEditCommitMessage);
  const openCreateBranchFrom = useUi((s) => s.openCreateBranchFrom);
  const openRangeReview = useUi((s) => s.openRangeReview);
  const openAiActions = useUi((s) => s.openAiActions);
  const selectedCommit = useRepo((s) => s.selectedCommit);
  const wipSelected = useRepo((s) => s.wipSelected);
  const selectionDiff = useRepo((s) => s.selectionDiff);
  const summary = useRepo((s) => s.summary);
  const graph = useRepo((s) => s.graph);
  const forge = useRepo((s) => s.forge);
  const checkoutDetached = useRepo((s) => s.checkoutDetached);
  const cherryPickCommit = useRepo((s) => s.cherryPickCommit);
  const cherryPickMany = useRepo((s) => s.cherryPickMany);
  const revertCommit = useRepo((s) => s.revertCommit);
  const revertMany = useRepo((s) => s.revertMany);
  const squashSelection = useRepo((s) => s.squashSelection);
  const amendHeadMessage = useRepo((s) => s.amendHeadMessage);
  const createTagAt = useRepo((s) => s.createTagAt);
  const createAnnotatedTagAt = useRepo((s) => s.createAnnotatedTagAt);
  const createWorktreeAt = useRepo((s) => s.createWorktreeAt);
  const createPatchAt = useRepo((s) => s.createPatchAt);
  const createPatchRangeAt = useRepo((s) => s.createPatchRangeAt);
  const resetBranchTo = useRepo((s) => s.resetBranchTo);
  const mergeInto = useRepo((s) => s.mergeInto);
  const rebaseOnto = useRepo((s) => s.rebaseOnto);
  const run = useBranchOp();
  if (!menu) return null;

  const { sha, shortSha } = menu;
  const cur = summary?.headBranch ?? "HEAD";
  const repoPath = summary?.path ?? null;
  const workdir = summary?.workdir ?? summary?.path ?? "";
  const resetHeadPrecondition = {
    branch: summary?.headBranch ?? null,
    oid: summary?.headOid ?? null,
  };

  const act = menuAction(close, run);

  // ---- Batch menu: a range/additive selection of 2+ commits ----
  // Ordered by graph row so operation order and the inclusive compare range
  // are derived once by the pure selection helper.
  const selection = menu.selection ?? [];
  const batch = buildCommitBatchPlan(graph, selection);
  const orderedSel = batch.ordered;
  if (selection.length > 1) {
    const n = selection.length;
    const oldest = orderedSel[orderedSel.length - 1];
    const newest = orderedSel[0];
    // Same relative order as the single-commit menu: create/compare/copy first,
    // then the tip cluster (cherry-pick/revert/squash) at the bottom. Patch and
    // Compare need a contiguous selection (the same first-parent base..head the
    // compare row uses), so a non-contiguous selection drops straight to Copy —
    // it stays sep-free there since it's the first row; otherwise it carries the
    // separator that follows Compare. Cherry-pick always starts the tip cluster,
    // so it always carries a separator. Batch keeps Copy N SHAs — multi-select
    // has no right-panel copy.
    const mixedReason = t("menus.commit.mixedMergenessReason");
    const groups: MenuItem[][] = [
      batch.compareRange
        ? [{
            label: t("menus.commit.createPatchFromMany", { count: n }),
            onClick: () => act(() => createPatchRangeAt(batch.compareRange!.base, batch.compareRange!.head)),
          }]
        : [],
      batch.compareRange
        ? [{
            label: t("menus.commit.compareRange", { oldest: oldest.slice(0, 7), newest: newest.slice(0, 7) }),
            onClick: () => {
              close();
              openRangeReview(
                batch.compareRange!.base,
                batch.compareRange!.head,
                t("menus.commit.comparingManyTitle", { count: n }),
              );
            },
          }]
        : [],
      [{
        label: t("menus.commit.copyManyShas", { count: n }),
        onClick: () => {
          close();
          void navigator.clipboard?.writeText(orderedSel.join("\n"));
        },
      }],
      [aiActionsItem(t("menus.common.aiActions"), openAiActions, orderedSel, wipSelected, selectionDiff?.workingBase ?? null)],
      [
        {
          label: t("menus.commit.cherryPickManyOnto", { count: n, branch: cur }),
          disabled: batch.mixedMergeness,
          disabledReason: mixedReason,
          onClick: () => {
            // git cherry-pick applies oldest-first; reverse the graph
            // (newest-first) order so the commits replay chronologically.
            act(() => cherryPickMany(batch.cherryPickOrder));
          },
        },
        {
          label: t("menus.commit.revertMany", { count: n }),
          disabled: batch.mixedMergeness,
          disabledReason: mixedReason,
          onClick: () =>
            confirmRevert({
              branch: cur,
              count: n,
              requestConfirm,
              proceed: () => act(() => revertMany(batch.revertOrder)),
            }),
        },
        ...squashMenuItems({
          graph, shas: orderedSel, branch: summary?.headBranch ?? null,
          repoPath: summary?.path ?? "", requestPrompt,
          submit: (message, target) => {
            void run(() => target
              ? squashSelection(orderedSel, message, target)
              : squashSelection(orderedSel, message));
          },
        }),
      ],
    ];
    return (
      <MenuPanel
        left={menu.x}
        top={menu.y}
        groups={groups}
        onClose={close}
        width={260}
        heading={batchHeading(t("menus.commit.batchHeading", { count: n }))}
      />
    );
  }

  // ---- Single-commit menu ----
  // Eligibility (subject/body lookup, local-only reword gate, forge-link
  // visibility, compare-with-selected) is derived once by the pure policy.
  const policy = deriveCommitContextMenuPolicy({
    sha,
    shortSha,
    graph,
    forge,
    headBranch: summary?.headBranch ?? null,
    selectedCommit,
  });
  const { subject, body, canRewordHead, forgeCommitUrl, forgeName, otherSelected } = policy;

  // Right-clicking the commit text gives the same git actions as its branch pill
  // (the pill just adds ref-level ops on top).
  const top: MenuItem[] = [
    { label: t("menus.commit.checkoutCommit"), icon: <CheckIcon className="h-4 w-4" />, onClick: () => act(() => checkoutDetached(sha)) },
  ];

  // Integrate: cherry-pick/revert stay flat (the everyday commit verbs); merge
  // and rebase onto a raw commit are the rare power move, folded away. The
  // "onto current" ops (cherry-pick/merge/rebase) are hidden when the target is
  // HEAD — they're no-ops there, and cherry-picking HEAD would leave git in an
  // empty cherry-pick sequence. Revert stays (reverting HEAD is meaningful). The
  // branch menu applies the same gate, so the HEAD-commit and current-branch
  // menus stay identical. Assembled last, right above the danger-toned Reset, so
  // Revert lands next to it.
  const isHeadCommit = graph?.head === sha;
  const integrate: MenuItem[] = [];
  if (!isHeadCommit) {
    integrate.push({ label: t("menus.commit.cherryPickOnto", { branch: cur }), onClick: () => act(() => cherryPickCommit(sha)) });
    integrate.push({
      label: t("menus.commit.integrateIntoCurrent"),
      note: t("menus.commit.integrateNote", { branch: cur }),
      submenu: [
        { label: t("menus.commit.mergeShortSha", { shortSha }), onClick: () => act(() => mergeInto(sha, cur)) },
        {
          label: t("menus.commit.rebaseOntoShortSha", { shortSha }),
          onClick: () =>
            confirmRebase({
              source: cur,
              onto: shortSha,
              needsCheckout: false,
              requestConfirm,
              proceed: () => act(() => rebaseOnto(cur, sha)),
            }),
        },
      ],
    });
  }
  // Revert last, so it sits right next to Reset in the assembled menu.
  integrate.push({
    label: t("menus.commit.revertCommit"),
    onClick: () =>
      confirmRevert({
        shortSha,
        branch: cur,
        requestConfirm,
        proceed: () => act(() => revertCommit(sha)),
      }),
  });
  integrate[0] = { ...integrate[0], icon: <BranchIcon className="h-4 w-4" /> };

  // Create: branch stays flat (the common one); the rarer create targets fold
  // into one submenu.
  const create: MenuItem[] = [
    { label: t("menus.commit.createBranchHere"), icon: <PlusIcon className="h-4 w-4" />, onClick: () => openCreateBranchFrom(sha) },
    {
      label: t("menus.common.create"),
      submenu: [
        { label: t("menus.commit.tagHere"), onClick: () => requestPrompt({ title: t("menus.commit.createTagTitle", { shortSha }), placeholder: t("menus.commit.createTagPlaceholder"), confirmLabel: t("menus.commit.createTagConfirm"), onSubmit: (name) => void run(() => createTagAt(name, sha)) }) },
        { label: t("menus.commit.annotatedTagHere"), onClick: () => promptAnnotatedTag(requestPrompt, run, createAnnotatedTagAt, sha, shortSha) },
        { label: t("menus.commit.worktreeAtCommit"), onClick: () => promptCreateWorktree(requestPrompt, run, createWorktreeAt, sha, workdir, shortSha, { detached: true }) },
        { label: t("menus.commit.worktreeWithBranch"), onClick: () => promptNewBranchWorktree(requestPrompt, run, createWorktreeAt, sha, workdir, shortSha) },
        { label: t("menus.commit.patchFromCommit"), onClick: () => act(() => createPatchAt(sha)) },
      ],
    },
    {
      label: t("menus.common.compare"),
      icon: <CompareIcon className="h-4 w-4" />,
      submenu: [
        { label: t("menus.commit.compareWithWorkingTree"), onClick: () => { close(); void openCompare({ base: sha, head: null, baseLabel: shortSha, headLabel: t("menus.commit.workingTreeLabel"), scope: "working", title: t("menus.commit.comparingWorkingTreeTitle", { shortSha }) }); } },
        {
          label: otherSelected ? t("menus.commit.compareWithOther", { shortSha: otherSelected.slice(0, 7) }) : t("menus.commit.compareWithSelected"),
          onClick: () => {
            close();
            if (otherSelected) {
              void openCompare({ base: otherSelected, head: sha, baseLabel: otherSelected.slice(0, 7), headLabel: shortSha, scope: "commit", title: t("menus.commit.comparingCommitsTitle", { head: shortSha, base: otherSelected.slice(0, 7) }) });
            } else {
              requestPrompt({ title: t("menus.commit.comparePromptTitle", { shortSha }), message: t("menus.commit.comparePromptMessage"), placeholder: t("menus.commit.comparePromptPlaceholder"), confirmLabel: t("menus.commit.comparePromptConfirm"), onSubmit: (other) => { const base = other.trim(); if (!base) return; void openCompare({ base, head: sha, baseLabel: base.length > 12 ? base.slice(0, 7) : base, headLabel: shortSha, scope: "commit", title: t("menus.commit.comparingCommitsTitle", { head: shortSha, base }) }); } });
            }
          },
        },
      ],
    },
  ];

  // Copy: SHA flat (the everyday one), subject/full-message/link folded into a
  // submenu. "Link to commit" only when the commit has a forge URL.
  const copy: MenuItem[] = [
    { label: t("menus.commit.copySha"), icon: <HashIcon className="h-4 w-4" />, onClick: () => { close(); void navigator.clipboard?.writeText(sha); } },
    {
      label: t("menus.common.copy"),
      icon: <CopyIcon className="h-4 w-4" />,
      submenu: [
        { label: t("menus.commit.copySubject"), onClick: () => { close(); void navigator.clipboard?.writeText(subject); } },
        { label: t("menus.commit.copyFullMessage"), onClick: () => { close(); void navigator.clipboard?.writeText(body ? `${subject}\n\n${body}` : subject); } },
        ...(forgeCommitUrl
          ? [{ label: t("menus.commit.copyLink"), onClick: () => { close(); void navigator.clipboard?.writeText(forgeCommitUrl); } }]
          : []),
      ],
    },
  ];

  // Open on the forge.
  const openRemote: MenuItem[] = [];
  if (forgeCommitUrl) {
    openRemote.push({
      label: forgeName ? t("menus.common.viewOnForge", { forge: forgeName }) : t("menus.common.viewOnRemote"),
      icon: <ExternalLinkIcon className="h-4 w-4" />,
      onClick: () => { close(); openExternalUrl(forgeCommitUrl); },
    });
  }

  // Danger: reword (unpushed HEAD only, until the history-rewrite ticket) as a
  // flat row, then a first-level, danger-toned "Reset ‹cur› to here ▸" — kept at
  // the first level so Reset sits at the same depth as it does on the branch menu.
  const danger: MenuItem[] = [];
  if (canRewordHead) {
    danger.push({ label: t("menus.commit.editCommitMessage"), onClick: () => requestEditCommitMessage({ message: t("menus.commit.editCommitMessageHint", { shortSha }), defaultValue: fullCommitMessage(subject, body), onSubmit: (msg) => { const next = splitCommitMessage(msg); void run(() => amendHeadMessage(next.summary, next.description)); } }) });
  }
  danger.push({
    label: t("menus.commit.resetCurrentToHere", { branch: cur }),
    icon: <WarningIcon className="h-4 w-4" />,
    tone: "danger",
    submenu: resetSubmenu({
      // `cur` spells a detached HEAD as "HEAD"; `branch` stays null for the op.
      title: localized("navigation:menus.commit.resetCurrentToTitle", { branch: cur, shortSha }),
      branch: summary?.headBranch ?? null,
      oid: sha,
      repoPath,
      requestConfirm,
      run,
      headPrecondition: resetHeadPrecondition,
      resetBranchTo,
    }),
  });

  // Groups, in the same order as the branch menu's: quick actions · create ·
  // copy · AI · open on the forge · integrate · danger.
  const groups: MenuItem[][] = [
    top,
    create,
    copy,
    // The WIP row rides along only when this commit is part of the live
    // selection — right-clicking some other commit while WIP happens to be
    // selected must not silently widen the scope to "commit + uncommitted".
    [
      aiActionsItem(
        t("menus.common.aiActions"),
        openAiActions,
        [sha],
        wipSelected && selection.includes(sha),
        selectionDiff?.workingBase ?? null,
      ),
    ],
    openRemote,
    integrate,
    danger,
  ];
  return (
    <MenuPanel left={menu.x} top={menu.y} groups={groups} onClose={close} width={260} heading={commitHeading(shortSha, subject)} />
  );
}

/** The single-commit heading: short sha (mono, accent) + truncated subject, so
 * the menu always names the commit it acts on — visually distinct from the
 * branch pill menu that opens on the same row. */
function commitHeading(shortSha: string, subject: string) {
  return (
    <div className="flex w-full items-center gap-1.5">
      <span className="shrink-0 font-mono text-[12px] font-medium text-[color:var(--accent)]">{shortSha}</span>
      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-600 dark:text-neutral-300">{subject}</span>
    </div>
  );
}

/** The batch heading, matching the single-commit menu's heading treatment. */
function batchHeading(label: string) {
  return (
    <div className="flex w-full items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-neutral-700 dark:text-neutral-200">
        {label}
      </span>
    </div>
  );
}

function aiActionsItem(
  label: string,
  open: (scope: AiActionsRequest) => void,
  commits: string[],
  wipSelected: boolean,
  workingBase: string | null,
): MenuItem {
  // Which variant this is — commits alone, commits + WIP, or one merged span —
  // is the scope module's call, not the menu's.
  const scope = scopeFromSelection({
    selectedCommits: commits,
    selectedCommit: null,
    wipSelected,
    workingBase,
  });
  return {
    label,
    icon: <SparkleIcon className="h-4 w-4 text-[color:var(--accent)]" />,
    shortcut: ShortcutId.AiActions,
    onClick: () => scope && open(scope),
  };
}
