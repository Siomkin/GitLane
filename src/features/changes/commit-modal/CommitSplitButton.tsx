// Outcome-labelled split commit action (commit panel redesign): the primary
// button says exactly what will happen ("Commit 2 files → develop"), and the
// caret opens the push / open-PR variants plus the commit-with-agent list that
// used to be a separate button. Amend is a visible composer option because it
// also provides the initial message instead of depending on one already typed.

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { TerminalAgent } from "@/lib/api";
import { CheckIcon, PushIcon, BranchIcon, ChevronDownIcon, SparkleIcon } from "@/components/ui/icons";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";

function CommitMenuItem({
  icon,
  disabled,
  title,
  onPick,
  trailing,
  children,
}: {
  icon: ReactNode;
  disabled?: boolean;
  title?: string;
  onPick: () => void;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <MenuItem
      disabled={disabled}
      title={title}
      onClick={onPick}
      className="flex h-8 w-full items-center gap-2 px-3 text-left text-[13px] text-neutral-700 data-disabled:cursor-not-allowed data-disabled:opacity-45 data-highlighted:bg-black/5 dark:text-neutral-200 dark:data-highlighted:bg-white/5"
    >
      <span aria-hidden className="shrink-0 text-neutral-400">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </MenuItem>
  );
}

export function CommitSplitButton({
  stagedCount,
  branch,
  amend,
  canCommit,
  blockedTitle,
  pushBlockedTitle,
  showOpenPr,
  agents,
  agentsDisabled,
  agentsDisabledTitle,
  onCommit,
  onCommitAndPush,
  onCommitPushOpenPr,
  onCommitWithAgent,
}: {
  stagedCount: number;
  /** The checked-out branch the commit lands on. */
  branch: string;
  amend: boolean;
  canCommit: boolean;
  /** Reason the plain commit actions are unavailable (shown as tooltip). */
  blockedTitle: string | null;
  /** Why the chained push actions are unavailable (e.g. detached HEAD), or
   * null when pushing is possible. Chained items disable on it — a plain
   * commit still works without a branch, but `pushCurrentBranch` cannot. */
  pushBlockedTitle: string | null;
  /** Whether the repo's forge supports pull requests. */
  showOpenPr: boolean;
  agents: TerminalAgent[];
  agentsDisabled: boolean;
  agentsDisabledTitle: string;
  onCommit: () => void;
  onCommitAndPush: () => void;
  onCommitPushOpenPr: () => void;
  onCommitWithAgent: (agent: TerminalAgent) => void;
}) {
  const { t } = useTranslation("changes");

  const label = amend
    ? t("composer.amendLastCommit")
    : t("composer.commitFilesToBranch", { count: stagedCount, branch });

  return (
    <div className="flex items-stretch">
      <button
        type="button"
        onClick={onCommit}
        disabled={!canCommit}
        title={blockedTitle ?? undefined}
        className={cn(
          "h-10 min-w-0 flex-1 truncate rounded-l-lg px-3 text-[13px] font-semibold transition-[filter]",
          canCommit
            ? "bg-[var(--accent)] text-white hover:brightness-110"
            : "cursor-not-allowed bg-black/[0.06] text-neutral-400 dark:bg-white/10",
          focusRing,
        )}
      >
        {label}
      </button>
      <Menu>
        <MenuTrigger
          aria-label={t("composer.moreCommitActions")}
          className={cn(
            "flex h-10 items-center justify-center rounded-r-lg border-l px-3 transition-[filter]",
            canCommit
              ? "border-white/25 bg-[var(--accent)] text-white hover:brightness-110"
              : "border-black/[0.06] bg-black/[0.06] text-neutral-500 hover:bg-black/10 dark:border-white/10 dark:bg-white/10 dark:text-neutral-300 dark:hover:bg-white/15",
            focusRing,
          )}
        >
          <ChevronDownIcon className="h-4 w-4" />
        </MenuTrigger>
        <MenuContent
          side="top"
          aria-label={t("composer.commitActionsAria")}
          className="w-[250px] py-1"
          style={{ maxHeight: "min(420px, 60vh, var(--available-height))" }}
        >
          <CommitMenuItem
            icon={<CheckIcon className="h-3.5 w-3.5" />}
            disabled={!canCommit}
            title={blockedTitle ?? undefined}
            onPick={onCommit}
          >
            {amend ? t("composer.amendLastCommit") : t("composer.commitToBranch", { branch })}
          </CommitMenuItem>
          <CommitMenuItem
            icon={<PushIcon className="h-3.5 w-3.5" />}
            disabled={!canCommit || Boolean(pushBlockedTitle)}
            title={pushBlockedTitle ?? blockedTitle ?? undefined}
            onPick={onCommitAndPush}
          >
            {amend ? t("composer.amendAndPush") : t("composer.commitAndPush")}
          </CommitMenuItem>
          {showOpenPr && !amend && (
            <CommitMenuItem
              icon={<BranchIcon className="h-3.5 w-3.5" />}
              disabled={!canCommit || Boolean(pushBlockedTitle)}
              title={pushBlockedTitle ?? blockedTitle ?? undefined}
              onPick={onCommitPushOpenPr}
            >
              {t("composer.commitPushOpenPr")}
            </CommitMenuItem>
          )}
          {agents.length > 0 && (
            <MenuGroup>
              <MenuSeparator className="mx-2 my-1" />
              <MenuGroupLabel className="px-3 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                {t("composer.commitWithAgent")}
              </MenuGroupLabel>
              {agents.map((agent) => (
                <CommitMenuItem
                  key={agent.id}
                  icon={<SparkleIcon className="h-3.5 w-3.5 text-[color:var(--accent)]" />}
                  disabled={agentsDisabled || !agent.available}
                  title={
                    agentsDisabled
                      ? agentsDisabledTitle
                      : agent.available
                        ? agent.command
                        : t("composer.notFoundOnPath", { command: agent.command })
                  }
                  onPick={() => onCommitWithAgent(agent)}
                  trailing={
                    !agent.available ? (
                      <span className="shrink-0 text-[11px] text-neutral-400">{t("composer.notOnPath")}</span>
                    ) : undefined
                  }
                >
                  {agent.name}
                </CommitMenuItem>
              ))}
            </MenuGroup>
          )}
        </MenuContent>
      </Menu>
    </div>
  );
}
