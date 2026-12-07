// Expanded (editing) presentation of one terminal agent: the name field on the
// top line beside the grip + switch + Duplicate/Delete, then the command with
// its live PATH "Check", then the description with the status chip and a "Done"
// button that collapses the row back to `AgentRowView`. A warning line appears
// while the row is invalid or its command isn't on PATH.
//
// Strictly about launching a CLI into a terminal tab. Agents that answer in the
// app are a separate list entirely (Settings → AI Agents).

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { bin, isAgentValid } from "./agentDraft";
import type { AgentRowProps } from "./AgentRow";
import {
  DragHandle,
  EnableSwitch,
  RowIconButton,
} from "./agentRowParts";
import { CopyIcon, TrashIcon, WarningIcon } from "@/components/ui/icons";

export function AgentRowEditor({
  agent,
  check,
  onHandleDown,
  onDone,
  onToggleEnabled,
  onNameChange,
  onCommandChange,
  onDescriptionChange,
  onCheck,
  onDuplicate,
  onDelete,
}: AgentRowProps) {
  const { t } = useTranslation("terminal");
  const label = agent.name.trim() || t("terminalAgents.fallbackLabel");
  const invalid = !isAgentValid(agent);
  const checking = check === "checking";
  const found = check === "found";
  const missing = check === "missing";
  const showStatus = checking || found || missing;
  const warn = invalid || missing;

  return (
    <div className="flex flex-col gap-2 p-2.5">
      <div className="flex items-center gap-2">
        <DragHandle label={label} onPointerDown={onHandleDown} tall />
        <EnableSwitch enabled={agent.enabled} label={label} onClick={onToggleEnabled} />
        <input
          value={agent.name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={t("terminalAgents.namePlaceholder")}
          aria-label={t("terminalAgents.nameAria")}
          spellCheck={false}
          className={cn(
            "h-9 min-w-0 flex-1 rounded-lg border bg-black/[0.02] px-2.5 text-[13.5px] font-semibold text-neutral-900 outline-none focus:border-[var(--accent)] focus:bg-white dark:bg-white/[0.04] dark:text-white dark:focus:bg-neutral-800",
            agent.name.trim() ? "border-transparent" : "border-rose-400/70",
          )}
        />
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <RowIconButton label={t("row.duplicateItem", { label })} title={t("row.duplicate")} onClick={onDuplicate}>
            <CopyIcon strokeWidth={1.7} className="h-4 w-4" />
          </RowIconButton>
          <RowIconButton label={t("row.deleteItem", { label })} title={t("row.delete")} onClick={onDelete} danger>
            <TrashIcon strokeWidth={1.7} className="h-4 w-4" />
          </RowIconButton>
        </div>
      </div>

      <div className="flex items-center gap-2 pl-[60px]">
        <input
          value={agent.command}
          onChange={(e) => onCommandChange(e.target.value)}
          placeholder="command --flags"
          aria-label={t("terminalAgents.commandAria")}
          spellCheck={false}
          className={cn(
            "h-9 min-w-0 flex-1 rounded-lg border bg-black/[0.02] px-2.5 font-mono text-[13px] text-neutral-700 outline-none focus:border-[var(--accent)] focus:bg-white dark:bg-white/[0.04] dark:text-neutral-200 dark:focus:bg-neutral-800",
            agent.command.trim() ? "border-transparent" : "border-rose-400/70",
          )}
        />
        <button
          type="button"
          onClick={onCheck}
          disabled={checking}
          title={t("terminalAgents.checkTitle")}
          className={cn(
            "inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-black/[0.1] bg-black/[0.03] px-3.5 text-[12.5px] font-medium text-neutral-700 transition hover:bg-black/[0.06] active:scale-[0.97] disabled:opacity-50 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.1]",
            focusRing,
          )}
        >
          {checking ? t("terminalAgents.checking") : t("terminalAgents.check")}
        </button>
      </div>

      <div className="flex items-center gap-2 pl-[60px]">
        <input
          value={agent.description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder={t("terminalAgents.descriptionPlaceholder")}
          aria-label={t("terminalAgents.descriptionAria")}
          spellCheck={false}
          className="h-8 min-w-0 flex-1 border-0 bg-transparent px-1 text-[12.5px] text-neutral-500 outline-none placeholder:text-neutral-300 dark:text-neutral-400 dark:placeholder:text-neutral-600"
        />
        {showStatus && (
          <div
            title={
              found
                ? t("terminalAgents.resolvesOnPath", { bin: bin(agent.command) })
                : missing
                  ? t("terminalAgents.notFoundOnPath", { bin: bin(agent.command) })
                  : t("terminalAgents.resolving")
            }
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium",
              found
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : missing
                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                found ? "bg-emerald-500" : missing ? "bg-amber-500" : "animate-pulse bg-neutral-400",
              )}
            />
            {found ? t("terminalAgents.onPath") : missing ? t("terminalAgents.notFound") : t("terminalAgents.checking")}
          </div>
        )}
        <button
          type="button"
          onClick={onDone}
          className={cn(
            "h-8 shrink-0 rounded-lg px-3.5 text-[12.5px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)]",
            focusRing,
          )}
        >
          {t("terminalAgents.done")}
        </button>
      </div>

      {warn && (
        <div className="flex items-center gap-1.5 pl-[60px] text-[12px] font-medium text-amber-600 dark:text-amber-400">
          <WarningIcon strokeWidth={1.8} className="h-3.5 w-3.5" />
          {invalid
            ? t("terminalAgents.requiredWarning")
            : t("terminalAgents.notOnPathWarning", { bin: bin(agent.command) })}
        </div>
      )}
    </div>
  );
}
