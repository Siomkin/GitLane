// The "AI Agents" settings panel: the agents that answer in-app requests
// (Draft / Improve a commit message, Describe changes) by speaking ACP.
//
// Layout follows AI Agents Redesign 1a — configured agents first, the full
// catalogue folded into a searchable Add picker underneath. List ops persist
// immediately; field edits use the row's Save (enabled only when dirty).

import { Trans, useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useListReorder } from "@/components/ui/useListReorder";
import { AiAgentRow } from "./AiAgentRow";
import { CliAgentOpenCard } from "./CliAgentOpenCard";
import { SupportedAgentsCard } from "./SupportedAgentsCard";
import { useAiAgentDraft } from "./useAiAgentDraft";

export function AiAgentsSettings() {
  const { t } = useTranslation("terminal");
  const editor = useAiAgentDraft();
  const { draft, error, saving } = editor;
  // Order is meaningful: it is the order Draft / Improve / Describe offer them.
  const layoutKey = draft.map((a) => `${a.id}${editor.isEditing(a.id) ? "*" : ""}`).join(" ");
  const { draggingId, registerEl, startDrag } = useListReorder(
    draft.map((a) => a.id),
    editor.move,
    layoutKey,
  );

  const firstEnabledId = draft.find((a) => a.enabled)?.id ?? null;

  return (
    <div className="flex h-full w-full flex-col">
      <div className="-mx-1 flex-none bg-white px-1 pb-5 pt-1 dark:bg-neutral-800">
        <h2 className="text-[28px] font-bold tracking-tight text-neutral-900 dark:text-white">
          {t("aiAgents.heading")}
        </h2>
        <p className="mt-2 max-w-[820px] text-[14px] leading-relaxed text-pretty text-neutral-500 dark:text-neutral-400">
          <Trans
            t={t}
            i18nKey="aiAgents.description"
            components={{ protocol: <span className="text-neutral-600 dark:text-neutral-300" /> }}
          />
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto pb-6 pr-2">
        <div className="mb-6">
          <CliAgentOpenCard />
        </div>

        <div className="mb-3 flex items-center gap-2">
          <span className="text-[11px] font-semibold tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
            {t("aiAgents.inUseHeading")}
          </span>
          <span className="grid h-[18px] place-items-center rounded-full bg-black/[0.06] px-1.5 text-[11px] font-semibold tabular-nums text-neutral-500 dark:bg-white/10 dark:text-neutral-400">
            {draft.length}
          </span>
          <span className="ml-auto text-[12.5px] text-neutral-400 dark:text-neutral-500">
            {t("aiAgents.reorderHint")}
          </span>
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-[12.5px] text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {draft.length === 0 ? (
          <div className="mb-8 rounded-xl border border-black/[0.07] bg-black/[0.02] p-5 text-[13px] leading-relaxed text-neutral-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-400">
            {t("aiAgents.empty")}
          </div>
        ) : (
          <div className="mb-8 flex flex-col gap-1.5">
            {draft.map((agent) => (
              <AiAgentRow
                key={agent.id}
                agent={agent}
                adapters={editor.adapters}
                isDefault={agent.enabled && agent.id === firstEnabledId}
                editing={editor.isEditing(agent.id)}
                dirty={editor.isDirty(agent.id)}
                saveDisabled={!editor.canSave(agent.id)}
                saving={saving}
                dragging={draggingId === agent.id}
                registerEl={registerEl(agent.id)}
                onHandleDown={startDrag(agent.id)}
                onChange={(patch) => editor.update(agent.id, patch)}
                onEdit={() => editor.startEdit(agent.id)}
                onCollapse={() => editor.collapse(agent.id)}
                onSave={() => editor.saveEdit(agent.id)}
                onCancel={() => editor.cancelEdit(agent.id)}
                onConnect={() => void editor.connect(agent.id)}
                onAddAnother={() => editor.addAnother(agent.id)}
                onDelete={() => editor.confirmDelete(agent)}
              />
            ))}
          </div>
        )}

        <SupportedAgentsCard
          addedCommands={new Set(draft.map((agent) => agent.command.trim()).filter(Boolean))}
          onAdd={editor.addFromAdapter}
          onAddCustom={editor.addCustom}
        />
      </div>

      <div className="-mx-9 flex h-16 shrink-0 items-center gap-3 border-t border-black/[0.06] bg-black/[0.02] px-9 dark:border-white/[0.06] dark:bg-black/20">
        <span className="text-[13px] text-neutral-500 dark:text-neutral-400">
          {t("aiAgents.globalScopeNote")}
        </span>
        <button
          type="button"
          onClick={editor.reset}
          disabled={saving}
          className={cn(
            "ml-auto h-9 rounded-lg px-3.5 text-[13px] font-semibold text-neutral-500 transition hover:bg-black/[0.04] hover:text-neutral-800 disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200",
            focusRing,
          )}
        >
          {t("terminalAgents.resetToDefaults")}
        </button>
      </div>
    </div>
  );
}
