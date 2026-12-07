// Compact (collapsed) presentation of one terminal agent: a single 46px line
// with the reorder grip, enable switch, name + command, a live PATH status dot,
// and the hover-revealed Edit / Duplicate / Delete actions. Clicking the name
// (or the pencil) expands the row into `AgentRowEditor`.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { bin, isAgentValid } from "./agentDraft";
import type { AgentRowProps } from "./AgentRow";
import {
  DragHandle,
  EnableSwitch,
  RowIconButton,
} from "./agentRowParts";
import { CopyIcon, EditIcon, TrashIcon, WarningIcon } from "@/components/ui/icons";

export function AgentRowView({
  agent,
  check,
  onHandleDown,
  onEdit,
  onToggleEnabled,
  onDuplicate,
  onDelete,
}: AgentRowProps) {
  const { t } = useTranslation("terminal");
  const label = agent.name.trim() || t("terminalAgents.fallbackLabel");
  const found = check === "found";
  const missing = check === "missing";
  const checking = check === "checking";
  // An agent missing its name or command is why Save stays disabled; surface it
  // right on the collapsed row (the editor's warning line is hidden here) so the
  // reason isn't invisible once the row is folded back up.
  const invalid = !isAgentValid(agent);
  const showStatus = !invalid && (found || missing || checking);

  return (
    <div className="group/row flex h-[46px] items-center gap-2 pl-1 pr-2">
      <DragHandle label={label} onPointerDown={onHandleDown} revealOnHover />
      <EnableSwitch enabled={agent.enabled} label={label} onClick={onToggleEnabled} />

      <button
        type="button"
        onClick={onEdit}
        className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
      >
        <span
          className={cn(
            "max-w-[280px] shrink-0 truncate text-[14px] font-semibold",
            agent.name.trim()
              ? "text-neutral-900 dark:text-white"
              : "italic text-neutral-400 dark:text-neutral-500",
          )}
        >
          {agent.name.trim() || t("terminalAgents.untitled")}
        </span>
        <span className="min-w-0 truncate font-mono text-[12.5px] text-neutral-400 dark:text-neutral-500">
          {agent.command}
        </span>
      </button>

      {invalid ? (
        <span
          role="img"
          aria-label={t("terminalAgents.incompleteAria")}
          title={t("terminalAgents.requiredWarning")}
          className="grid h-4 w-4 shrink-0 place-items-center text-amber-500"
        >
          <WarningIcon strokeWidth={1.9} className="h-3.5 w-3.5" />
        </span>
      ) : showStatus ? (
        <span
          title={
            found
              ? t("terminalAgents.resolvesOnPath", { bin: bin(agent.command) })
              : missing
                ? t("terminalAgents.notFoundOnPath", { bin: bin(agent.command) })
                : t("terminalAgents.resolving")
          }
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            found ? "bg-emerald-500" : missing ? "bg-amber-500" : "animate-pulse bg-neutral-400",
          )}
        />
      ) : null}

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100">
        <RowIconButton label={t("row.editItem", { label })} title={t("row.edit")} onClick={onEdit}>
          <EditIcon strokeWidth={1.7} className="h-4 w-4" />
        </RowIconButton>
        <RowIconButton label={t("row.duplicateItem", { label })} title={t("row.duplicate")} onClick={onDuplicate}>
          <CopyIcon strokeWidth={1.7} className="h-4 w-4" />
        </RowIconButton>
        <RowIconButton label={t("row.deleteItem", { label })} title={t("row.delete")} onClick={onDelete} danger>
          <TrashIcon strokeWidth={1.7} className="h-4 w-4" />
        </RowIconButton>
      </div>
    </div>
  );
}
