import { canCreatePullRequests } from "@/lib/remotes/forgeHelp";
import {
  BranchKind,
  type BranchInfo,
  type CommitNode,
  type RepoForge,
  type RepoGraph,
  type RepoSummary,
  type AcpAgent,
  type TerminalAgent,
  type WorkingChanges,
} from "@/lib/api";
import { fileWriteGuard, findGuardedFile } from "@/lib/advancedRepoState";
import {
  currentBranchSyncView,
  publishUsesConfiguredUpstream,
  resolveDefaultPublishTarget,
} from "@/lib/branchSync";
import { fullCommitMessage } from "@/lib/commitMessage";
import { i18n } from "@/lib/i18n";
import { isRemoteLocator, remoteUnavailableLabel } from "@/lib/paths";
import { ComposerMode, type ConventionalFields } from "@/lib/conventionalCommit";
import { isCommitReachableFromRemote } from "@/store/selection";
import { selectEnabledAgents } from "@/features/terminal/agents";
import { selectInAppAgents } from "@/store/acpAgents";

/** The structural subset of the store's draft request this pure module needs —
 *  kept local rather than imported so the derivation has no store dependency. */
interface ActiveAgentDraft {
  repoPath: string;
  agentName: string;
  startedAt: number;
  token: string;
}

export interface CommitComposerDerivationInput {
  changes: WorkingChanges;
  summary: RepoSummary | null;
  forge: RepoForge | null;
  graph: RepoGraph | null;
  message: string;
  mode: ComposerMode;
  fields: ConventionalFields;
  identityUsable: boolean;
  agents: TerminalAgent[];
  acpAgents: AcpAgent[];
  agentDraft: ActiveAgentDraft | null;
  amend: boolean;
}

export interface CommitComposerDerivations {
  staged: WorkingChanges["staged"];
  branch: string;
  headCommit: CommitNode | null;
  canAmend: boolean;
  headPublished: boolean;
  /** Agents that can answer in-app — the Draft / Improve picker. */
  agents: AcpAgent[];
  /** Agents that can be launched into a terminal — "Commit with agent", which
   *  hands the work off rather than collecting an answer. */
  terminalAgents: TerminalAgent[];
  draftingAgent: string | null;
  /** The in-flight draft request scoped to this repo — carries when it started,
   *  for the waiting banner's elapsed clock. */
  draftRun: ActiveAgentDraft | null;
  commitBlocked: string | null;
  hasStaged: boolean;
  messageReady: boolean;
  canCommit: boolean;
  commitDisabledTitle: string | null;
  pushBlockedTitle: string | null;
  showOpenPr: boolean;
  draftDisabled: boolean;
  draftDisabledTitle: string;
  agentsDisabled: boolean;
  agentsDisabledTitle: string;
}

export function deriveCommitComposer({
  changes,
  summary,
  forge,
  graph,
  message,
  mode,
  fields,
  identityUsable,
  agents: agentsRaw,
  acpAgents,
  agentDraft,
  amend,
}: CommitComposerDerivationInput): CommitComposerDerivations {
  const staged = changes.staged;
  const headCommit =
    graph?.commits.find((commit) => commit.id === graph.head && !commit.stash) ?? null;
  const canAmend = Boolean(summary?.headBranch) && headCommit !== null;
  const headPublished =
    headCommit !== null && isCommitReachableFromRemote(graph, headCommit.id);
  // Draft / Improve need an answer back, so only ACP-capable agents qualify.
  const agents = selectInAppAgents(acpAgents);
  const terminalAgents = selectEnabledAgents(agentsRaw);
  const draftRun = agentDraft && agentDraft.repoPath === summary?.path ? agentDraft : null;
  const draftingAgent = draftRun?.agentName ?? null;
  const commitBlocked = fileWriteGuard(findGuardedFile(staged, changes), changes);
  const hasStaged = staged.length > 0;
  const remote = summary !== null && isRemoteLocator(summary.path);
  const messageReady =
    mode === ComposerMode.Conventional
      ? fields.subject.trim().length > 0
      : message.trim().length > 0;
  const canCommit = hasStaged && messageReady && !commitBlocked && identityUsable;
  const commitDisabledTitle =
    commitBlocked ??
    (!hasStaged
      ? i18n.t("changes:composer.blocked.stageToCommit")
      : !messageReady
        ? mode === ComposerMode.Conventional
          ? i18n.t("changes:composer.blocked.writeSummary")
          : i18n.t("changes:composer.blocked.writeMessage")
        : !identityUsable
          ? i18n.t("changes:composer.blocked.needIdentity")
          : null);

  return {
    staged,
    branch: summary?.headBranch ?? "HEAD",
    headCommit,
    canAmend,
    headPublished,
    agents,
    terminalAgents,
    draftingAgent,
    draftRun,
    commitBlocked,
    hasStaged,
    messageReady,
    canCommit,
    commitDisabledTitle,
    pushBlockedTitle:
      amend && headPublished
        ? i18n.t("changes:composer.blocked.amendPublishedPush")
        : summary?.headBranch
          ? null
          : i18n.t("changes:composer.blocked.checkoutBranchToPush"),
    // Unlike the PR panel, the composer waits for detection before offering it.
    showOpenPr: forge != null && canCreatePullRequests(forge),
    draftDisabled: !hasStaged || Boolean(commitBlocked) || draftingAgent !== null,
    draftDisabledTitle: !hasStaged
      ? i18n.t("changes:composer.blocked.stageBeforeDraft")
      : commitBlocked ?? i18n.t("changes:composer.blocked.waitForDraft"),
    // A remote tab's terminal is on the server, where these agents were never
    // looked for (remote-server-terminal).
    agentsDisabled: remote || !hasStaged || Boolean(commitBlocked) || !identityUsable,
    agentsDisabledTitle: remote
      ? remoteUnavailableLabel()
      : !hasStaged
        ? i18n.t("changes:composer.blocked.stageBeforeAgentCommit")
        : commitBlocked ?? i18n.t("changes:composer.blocked.needIdentityForAgent"),
  };
}

export interface AmendTransition {
  amend: boolean;
  /** Null means the shared draft must be left exactly as-is. */
  message: string | null;
}

export function nextAmendTransition(
  canAmend: boolean,
  amend: boolean,
  message: string,
  headCommit: CommitNode | null,
): AmendTransition | null {
  if (!canAmend) return null;
  const next = !amend;
  const prefill = headCommit
    ? fullCommitMessage(headCommit.summary, headCommit.body)
    : "";
  if (next && message.trim().length === 0 && prefill) {
    return { amend: next, message: prefill };
  }
  if (!next && message === prefill) {
    return { amend: next, message: "" };
  }
  return { amend: next, message: null };
}

export interface PublishPromptDetails {
  title: string;
  message: string;
  placeholder: string;
  defaultValue: string;
  defaultRemote: string;
  confirmLabel: string;
}

export function publishPromptDetails(
  summary: RepoSummary | null,
  branches: BranchInfo[],
): PublishPromptDetails | null {
  const branch = summary?.headBranch;
  if (!branch || !currentBranchSyncView(summary, branches).needsPublishPrompt) return null;
  const info = branches.find(
    (candidate) => candidate.kind === BranchKind.Local && candidate.name === branch,
  );
  const upstreamResolves = publishUsesConfiguredUpstream(info, branches);
  const { target: defaultValue, remote: defaultRemote } = resolveDefaultPublishTarget(
    branches,
    branch,
    info?.upstream,
    upstreamResolves,
    info?.upstreamRemote,
  );
  return {
    title: i18n.t("changes:composer.publish.title", { branch }),
    message: i18n.t("changes:composer.publish.message", { branch }),
    placeholder: i18n.t("changes:composer.publish.placeholder"),
    defaultValue,
    defaultRemote,
    confirmLabel: i18n.t("changes:composer.publish.confirmLabel"),
  };
}

export function branchSyncIsUpToDate(branches: BranchInfo[], branch: string): boolean {
  const head = branches.find(
    (candidate) => candidate.kind === BranchKind.Local && candidate.name === branch,
  );
  return head?.sync?.status === "upToDate";
}

export function buildCommitAgentInstruction(
  message: string,
  amend: boolean,
  configuredInstruction: string,
): string {
  return (
    message.trim() ||
    (amend
      ? "Read the staged diff once (`git diff --staged`), add it to the previous commit, and update the commit message only if it no longer fits. Do not open files, run tests, or search the codebase — the diff is the only evidence."
      : `${configuredInstruction.trim()} Then commit using that message.`)
  );
}

/** What the agent is asked to do — draft a message, or improve the one already
 *  in the composer. ACP carries the answer back, so the prompt asks for the
 *  message only; Commit with agent (terminal) appends the commit step instead. */
export function buildDraftAgentTask(draftInstruction: string, existingMessage: string): string {
  const existingDraft = existingMessage.trim();
  const task = `${draftInstruction.trim()} Reply with the commit message and nothing else.`;
  return existingDraft
    ? `${task} Use it to improve this existing conventional commit message: ${JSON.stringify(existingDraft)}.`
    : task;
}
