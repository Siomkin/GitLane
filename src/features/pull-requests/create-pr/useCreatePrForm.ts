// All state and derivation for the create-PR dialog, so the components below it
// stay presentational. Owns the target mode, the description draft and its undo,
// reviewer selection, and the submit that closes the dialog.

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BranchKind, type BranchInfo, type PrReviewerCandidate } from "@/lib/api";
import { useAccounts } from "@/store/accounts";
import { useNotifications } from "@/store/notifications";
import { PR_PENDING_ACTION, anyPrActionPending, isPrActionPending, usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useRunPrAction } from "@/features/pull-requests/usePrAction";
import { branchNameOf, guessBase, readableRef } from "./branchRefs";
import { bodyFromCommits, type PrTemplateRef } from "./prTemplates";
import {
  mergeOrderNote,
  resolvePrPublishPlan,
  stackCandidates,
  stackChain,
  stackMapRows,
  stackParent,
} from "./prTargets";
import {
  readTemplate,
  useAncestorRefs,
  useDefaultBase,
  usePrTemplates,
  useRangeRead,
} from "./useCreatePrReads";

/** Which editor pane the description shows. */
export const DESCRIPTION_TAB = { Write: "write", Preview: "preview" } as const;
export type DescriptionTab = (typeof DESCRIPTION_TAB)[keyof typeof DESCRIPTION_TAB];

export function useCreatePrForm() {
  const { t } = useTranslation("pulls");
  const close = useUi((s) => s.closeCreatePr);
  const showToast = useUi((s) => s.showToast);
  const dialogGeneration = useUi((s) => s.createPrGeneration);
  const requestedHead = useUi((s) => s.createPrHead);
  const summary = useRepo((s) => s.summary);
  const branches = useRepo((s) => s.branches);
  const remotes = useRepo((s) => s.remotes);
  const forge = useRepo((s) => s.forge);
  const prs = usePulls((s) => s.pullRequests);
  const createPr = usePulls((s) => s.createPr);
  const loadPullRequests = usePulls((s) => s.loadPullRequests);
  const loadReviewerCandidates = usePulls((s) => s.loadReviewerCandidates);
  const pending = usePulls(anyPrActionPending());
  // Create files no PR number yet; action-only is the whole question here.
  const creating = usePulls(isPrActionPending(PR_PENDING_ACTION.Create));
  // Primitives only: for token-authenticated forges `prAccountRef()` builds a
  // fresh object per call, and selecting that object loops React forever.
  const accountLogin = useAccounts((s) => s.prAccountRef()?.login ?? null);
  const accountHost = useAccounts((s) => s.prAccountRef()?.host ?? null);
  const publishBranch = useRepo((s) => s.publishBranch);
  const run = useRunPrAction();

  const repoPath = summary?.path ?? null;
  // The graph's branch menu names the branch it was opened from; every other
  // entry point means the checked-out one.
  const head = requestedHead ?? summary?.headBranch ?? "";
  const repoDefaultBase = useDefaultBase(repoPath, head);

  const [stackMode, setStackMode] = useState(false);
  // Null until the user picks one, so the repo's default branch can land as
  // soon as the read returns without overwriting a choice already made.
  const [pickedBase, setPickedBase] = useState<string | null>(null);
  const base = pickedBase ?? repoDefaultBase ?? guessBase(branches, head);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tab, setTab] = useState<DescriptionTab>(DESCRIPTION_TAB.Write);
  const [draft, setDraft] = useState(false);
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<PrReviewerCandidate[]>([]);
  // The description before "From commits" or a template replaced it. Null when
  // there is nothing to restore, which is also what hides the undo button.
  const [replacedBody, setReplacedBody] = useState<string | null>(null);
  // Covers the whole publish-then-create sequence. `pending` only turns true
  // once `createPr` reaches the store, which leaves the publish window open to
  // a second click — two pushes and two pull requests.
  const [submitting, setSubmitting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [pinnedPrRepositoryId, setPinnedPrRepositoryId] = useState<string>();
  const busyRef = useRef(false);

  // Stacking only holds inside one repository, and only on a forge whose adapter
  // declares it. A forge we haven't identified yet is treated as not stacking
  // rather than optimistically offering a tab that may vanish — a control that
  // appears and disappears while the dialog is open is worse than one that
  // arrives once.
  const stackingSupported = forge?.capabilities?.stacks === true;
  const remote = useMemo(() => branchRemote(branches, head), [branches, head]);
  const byRef = useMemo(
    () => stackCandidates(prs, remote, head),
    [prs, remote, head],
  );
  const ancestors = useAncestorRefs(
    repoPath,
    head,
    useMemo(() => [...byRef.keys()], [byRef]),
    stackingSupported,
  );
  const parent = useMemo(() => stackParent(ancestors, byRef), [ancestors, byRef]);
  const canStack = stackingSupported && parent !== null;
  const stacked = canStack && stackMode;

  // Two spellings of the same target, deliberately kept apart. `targetRef` is
  // what git resolves locally and may be a remote-tracking ref; `targetBranch`
  // is the branch name the forge is told, because a pull request targets a
  // branch. Conflating them opens pull requests against "origin/develop".
  const targetRef = stacked && parent ? parent.ref : readableRef(branches, base);
  const targetBranch = stacked && parent ? parent.pr.branch : branchNameOf(branches, base);
  const range = useRangeRead(repoPath, targetRef, head);
  const templates = usePrTemplates(repoPath);

  // The range is newest first, so its first commit is the head's last one —
  // its subject is the default title. Seeded once per open: a title the user
  // typed (even before the range landed) or cleared is never replaced.
  const titleSeededRef = useRef(false);
  const lastSubject = range.commits[0]?.summary ?? null;
  useEffect(() => {
    if (titleSeededRef.current || lastSubject === null) return;
    titleSeededRef.current = true;
    setTitle((current) => (current === "" ? lastSubject : current));
  }, [lastSubject]);

  const chain = useMemo(
    () => (stacked && parent ? stackChain(parent.pr, prs) : []),
    [stacked, parent, prs],
  );
  const mapRows = stackMapRows({
    head,
    chain,
    trunk: chain.length > 0 ? chain[chain.length - 1].base : targetBranch,
    commitCount: range.failed ? null : range.commits.length,
    createdNumber: null,
  });

  useEffect(() => {
    let alive = true;
    void loadReviewerCandidates().then((found) => {
      if (alive) setCandidates(found);
    });
    return () => {
      alive = false;
    };
  }, [loadReviewerCandidates]);

  // Stack detection reads the pull request list, and from the graph that list
  // is whatever the repo-open prefetch left behind — quite possibly older than
  // the pull request this branch was cut from, in which case the stack tab
  // silently never appears. The PRs panel force-loads on open, which is why
  // stacking only worked from there. Refresh on our own account so the answer
  // does not depend on which surface raised the dialog.
  useEffect(() => {
    // A repo switch or close rejects a load that was queued behind the
    // prefetch; there is nothing left to refresh in that case. Any other
    // failure leaves the list as it was — stacking simply isn't offered, which
    // is the same thing the user sees when there is no stack.
    loadPullRequests(true, true).catch(() => {});
  }, [loadPullRequests]);

  const applyBody = (next: string) => {
    setReplacedBody(body);
    setBody(next);
    setTab(DESCRIPTION_TAB.Write);
  };

  // A branch with no upstream (or tracking a differently-named base) has no
  // same-named upstream tracking yet. Auto-publish it only when its destination
  // matches the PR's resolved target repository; otherwise block submission
  // and explain that cross-repository PRs are unsupported.
  const headInfo = branches.find((b) => b.kind === BranchKind.Local && b.name === head);
  const { publishTarget, publishRemote, crossRepoError: routingError, awaitingForge } = resolvePrPublishPlan({
    head,
    headInfo,
    branches,
    remotes,
    forgeResolved: forge !== null,
    prRemote: forge?.prRemote,
    prRemotes: forge?.prRemotes,
  });

  const currentPrRepositoryId = forge?.prRepositoryId ?? undefined;
  const prRepositoryId = pinnedPrRepositoryId ?? (publishTarget ? currentPrRepositoryId : undefined);
  let crossRepoError = routingError;
  if (pinnedPrRepositoryId && pinnedPrRepositoryId !== currentPrRepositoryId) {
    crossRepoError = t("createPr.errors.repoChanged");
  } else if (publishTarget && !prRepositoryId) {
    crossRepoError = t("createPr.errors.cannotVerifyRepo");
  }

  const canSubmit =
    !!title.trim() &&
    !!targetBranch &&
    !!head &&
    targetBranch !== head &&
    crossRepoError === null &&
    !awaitingForge;
  const closeCurrent = () => close(dialogGeneration);

  const submit = async () => {
    // The ref, not `submitting`, is what closes the double-click window: two
    // clicks dispatched before React re-renders both read the same `false` from
    // state, and the second would push and open a second pull request. Mirrors
    // the keyed PR-action runner's `busyRef`.
    if (!canSubmit || pending || busyRef.current) return;
    busyRef.current = true;
    // A refresh during publish can turn the next submit into a create-only
    // operation. Keep the selected destination even if publish fails partway.
    if (publishTarget) setPinnedPrRepositoryId(prRepositoryId);
    // The dialog may be closed, reopened, or pointed at another repo while the
    // create is in flight; only the instance that started it may close on the
    // answer (the generation guard mirrors the previous dialog's contract).
    const ownsResult = () => {
      const ui = useUi.getState();
      return (
        !!repoPath &&
        useRepo.getState().summary?.path === repoPath &&
        ui.createPrOpen &&
        ui.createPrGeneration === dialogGeneration
      );
    };
    setSubmitting(true);
    try {
      const ok = await run(async () => {
        if (publishTarget) {
          setPublishing(true);
          try {
            await publishBranch(head, publishTarget, publishRemote, prRepositoryId);
          } finally {
            setPublishing(false);
          }
          // Publishing can take a while, and the dialog stays interactive
          // behind it. If it was closed, reopened, or pointed at another repo
          // in the meantime, the pull request must not be created at all —
          // `ownsResult` only decides who may act on the answer.
          if (!ownsResult()) {
            // The push itself went through: a remote branch exists and an
            // upstream was written. Say so — the dialog that knew is gone, and
            // the runner's catch drops this error precisely because nobody owns
            // the result any more.
            useNotifications.getState().notify({
              kind: "info",
              title: t("createPr.notifications.pushedTitle", { head, target: publishTarget }),
              body: t("createPr.notifications.pushedBody"),
            });
            throw new Error("Cancelled while pushing the branch.");
          }
        }
        // Bottom-first, which is the order `gh stack link` expects. Empty in
        // base mode, so the link step is skipped entirely.
        const stackBelow = stacked ? [...chain].reverse().map(({ num, url }) => ({ num, url })) : [];
        return createPr(
          { base: targetBranch, head, title: title.trim(), body, draft, reviewers, prRepositoryId },
          stackBelow,
        );
      }, ownsResult);
      if (ok) closeCurrent();
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  };

  return {
    head,
    branches,
    base,
    setBase: setPickedBase,
    targetBranch,
    setStacked: setStackMode,
    canStack,
    stacked,
    parent: parent?.pr ?? null,
    mapRows,
    // Layers counted from the trunk; the new pull request is always the top
    // one, so it is "layer N of N" until something is stacked on it later.
    mapMeta: stacked
      ? t("createPr.map.layerOf", { position: chain.length + 1, total: chain.length + 1 })
      : t("createPr.map.singlePr"),
    mergeNote: stacked ? mergeOrderNote(chain) : "",
    range,
    title,
    setTitle,
    body,
    setBody,
    tab,
    setTab,
    draft,
    setDraft,
    reviewers,
    setReviewers,
    candidates,
    templates,
    replacedBody,
    account: accountLogin && accountHost ? { login: accountLogin, host: accountHost } : null,
    // A clicked chip must never do nothing. `list_repo_files` offers untracked
    // paths too, so "not committed yet" is a routine miss rather than a bug —
    // but it looks identical to a dead button unless it is said out loud.
    applyTemplate: async (template: PrTemplateRef) => {
      if (!repoPath) return;
      try {
        const text = await readTemplate(repoPath, template.path);
        if (text === null) {
          showToast(t("createPr.templates.uncommitted", { file: template.file }), "error");
          return;
        }
        applyBody(text);
      } catch (e) {
        showToast(t("createPr.templates.readFailed", { file: template.file, error: String(e) }), "error");
      }
    },
    fillFromCommits: () => applyBody(bodyFromCommits(range.commits)),
    restoreDraft: () => {
      if (replacedBody === null) return;
      setBody(replacedBody);
      setReplacedBody(null);
    },
    canSubmit,
    publishTarget,
    crossRepoError,
    awaitingForge,
    submitting,
    publishing,
    pending,
    creating,
    closeCurrent,
    submit,
  };
}

/**
 * The remote to spell candidate refs against.
 *
 * The checked-out branch's own remote when it has one, else whichever remote
 * the repo's remote-tracking branches came from. The fallback matters: a branch
 * cut for stacking is typically not pushed yet, so it has no remote of its own,
 * but the layer below it certainly does.
 */
function branchRemote(branches: BranchInfo[], head: string | null): string | null {
  const branch = head
    ? branches.find((b) => b.kind === BranchKind.Local && b.name === head)
    : undefined;
  return (
    branch?.pushRemote ??
    branch?.upstreamRemote ??
    branch?.remote ??
    branches.find((b) => b.kind === BranchKind.Remote && b.remote)?.remote ??
    null
  );
}


