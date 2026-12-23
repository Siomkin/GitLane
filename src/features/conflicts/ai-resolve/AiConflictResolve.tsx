// "Resolve with AI" for the conflict workspace: a note per file, a progress
// banner while the agent runs, and "Resolve all" — every unresolved text
// conflict in one agent session.
//
// Purely presentational over `useAiResolveRuns` — the runs outlive the selected
// file, so switching files (or starting a "Resolve all" sweep) never loses work
// that is still running. The row shows only the selected file's own run: a
// sweep resolves several files at once, so another file's status here says
// nothing about this one. Answers land in Output (ticks, custom hunk text, or a
// whole-file rewrite) — Output is the review surface, so this row holds no diff
// of its own, only the Apply & stage / Discard pair for what landed there.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AcpAgent } from "@/lib/api";
import { useAcpAgents, selectInAppAgents } from "@/store/acpAgents";
import { AgentActionControl } from "@/features/changes/agent-run/AgentActionControl";
import { AgentRunStatus } from "@/features/changes/agent-run/AgentRunStatus";
import { useAcpProgress, useElapsed, waitingStatus } from "@/features/changes/agent-run/agentRun";
import { basename } from "@/lib/paths";
import type { AiResolveRuns } from "./useAiResolveRuns";

const EMPTY_AGENTS: AcpAgent[] = [];

export function AiConflictResolve({
  path,
  /** Every unresolved text conflict, in list order — the "Resolve all" target. */
  allPaths,
  runs,
  onDiscardProposal,
}: {
  path: string;
  allPaths: string[];
  runs: AiResolveRuns;
  /** Throw the proposal away and put the editor back the way it was. */
  onDiscardProposal: (path: string) => void;
}) {
  const { t } = useTranslation("conflicts");
  const agentsRaw = useAcpAgents((s) => s.agents ?? EMPTY_AGENTS);
  const agents = useMemo(() => selectInAppAgents(agentsRaw), [agentsRaw]);
  const loadAgents = useAcpAgents((s) => s.loadAgents);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const run = runs.runs[path];
  const elapsed = useElapsed(run?.startedAt ?? null);
  const progress = useAcpProgress(run?.runId ?? null);
  const waitingLabel =
    run?.startedAt != null
      ? waitingStatus({
          agentName: run.agentName,
          progress,
          elapsedMs: Date.now() - run.startedAt,
          verb: "resolving",
        })
      : null;

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  // Nothing to offer until an ACP agent is configured in Settings.
  if (agents.length === 0) return null;

  const noteFor = (target: string) => notes[target] ?? "";
  const start = (agent: AcpAgent, targets: string[]) =>
    runs.start(agent, targets, noteFor);
  const label =
    run?.startedAt != null
      ? t("ai.resolving")
      : run?.error
        ? t("ai.tryAgain")
        : run?.proposed
          ? t("ai.resolveAgain")
          : t("ai.resolveWithAi");

  return (
    <section
      aria-label={t("ai.sectionAria")}
      className="rounded-xl border border-black/5 bg-white px-3 py-2.5 dark:border-white/5 dark:bg-neutral-800"
    >
      <div className="flex items-center gap-2">
        <input
          value={noteFor(path)}
          onChange={(e) => setNotes((prev) => ({ ...prev, [path]: e.target.value }))}
          placeholder={t("ai.notePlaceholder", { name: basename(path) })}
          aria-label={t("ai.noteAria")}
          className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-2.5 py-1.5 text-[12.5px] outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] dark:border-white/10"
        />
        {run && (
          <button
            type="button"
            onClick={() =>
              run.proposed
                ? onDiscardProposal(path)
                : run.startedAt != null || run.queued
                  ? runs.stop(path)
                  : runs.clear(path)
            }
            className="rounded-md px-2 py-1 text-[11px] font-medium text-neutral-400 hover:bg-black/5 hover:text-neutral-600 dark:hover:bg-white/10 dark:hover:text-neutral-200"
          >
            {run.startedAt != null || run.queued ? t("ai.stop") : t("ai.discard")}
          </button>
        )}
        {allPaths.length > 1 && (
          <AgentActionControl
            agents={agents}
            activeAgentId={null}
            label={t("ai.resolveAll", { count: allPaths.length })}
            actionTitle={t("ai.resolveAllTitle")}
            buttonAriaLabel={t("ai.resolveAllAria", { count: allPaths.length })}
            menuLabel={t("ai.resolveAllMenu")}
            placement="down"
            disabled={runs.busy}
            disabledTitle={t("ai.waitTitle")}
            onPick={(agent) => start(agent, allPaths)}
          />
        )}
        <AgentActionControl
          agents={agents}
          activeAgentId={null}
          label={label}
          buttonAriaLabel={t("ai.resolveButtonAria", { label })}
          menuLabel={t("ai.resolveMenu")}
          placement="down"
          disabled={run?.startedAt != null || !!run?.queued}
          disabledTitle={t("ai.waitTitle")}
          onPick={(agent) => start(agent, [path])}
        />
      </div>

      {/* A queued file reads as the same kind of work as a running one — same
          banner, same spinner — or a stalled-looking row is all the user sees
          while the sweep is busy elsewhere. */}
      {run?.queued && <AgentRunStatus>{t("ai.preparing", { agent: run.agentName })}</AgentRunStatus>}
      {waitingLabel && <AgentRunStatus elapsed={elapsed}>{waitingLabel}</AgentRunStatus>}
      {run?.proposed && (
        <p role="status" className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          {t("ai.resolvedNotice", { agent: run.agentName, name: basename(path) })}
        </p>
      )}
      {run?.error && (
        <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
          {run.error}
        </p>
      )}
    </section>
  );
}
