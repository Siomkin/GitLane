// The "hand to agent" message composer. Local review comments are pinned to diff
// line ranges (see the review/comments module); the docked HandToAgentBar opens
// this dialog — an *editable* message composed from the comments that the user
// can Copy or push into the in-app terminal agent. Comments are session-only
// (never persisted); the composed text is the artefact.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { remoteUnavailableLabel, useIsRemoteRepo } from "@/hooks/useIsRemoteRepo";
import { cn } from "@/lib/cn";
import { basename } from "@/lib/paths";
import { focusRing } from "@/lib/ui";
import { useTerminalAgents } from "@/store/terminalAgents";
import { useUi } from "@/store/ui";
import { CloseIcon, DiamondIcon } from "@/components/ui/icons";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import { composeAgentMessage, orderedNotes } from "@/features/review/comments/notes";
import { selectEnabledAgents } from "@/features/terminal/agents";
import { Select } from "@/components/ui/Select";

/** The popup: an editable, pre-composed message with an agent picker + Copy /
 * Send-to-terminal. */
export function AgentMessageDialog() {
  const { t } = useTranslation("review");
  const open = useUi((s) => s.agentMessageOpen);
  const surfaces = useUi((s) => s.agentMessageSurfaces);
  const allNotes = useUi((s) => s.reviewNotes);
  const removeReviewNote = useUi((s) => s.removeReviewNote);
  const close = useUi((s) => s.closeAgentMessage);
  const sendToTerminal = useUi((s) => s.sendToTerminal);
  // Only the comments from the surface(s) that opened the dialog are handed off.
  const surfaceSet = useMemo(() => new Set(surfaces), [surfaces]);
  const notes = useMemo(
    () => allNotes.filter((n) => surfaceSet.has(n.surface)),
    [allNotes, surfaceSet],
  );
  const agentsRaw = useTerminalAgents((s) => s.agents);
  const loadAgents = useTerminalAgents((s) => s.loadAgents);
  const [draft, setDraft] = useState("");
  // Tracks whether the user has manually edited the composed message, so note
  // changes (e.g. removing one from the list) don't clobber their edits.
  const [dirty, setDirty] = useState(false);
  const { copy: copyText } = useCopyFeedback();
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  // Copy still works on a remote tab; Send would start the agent on the server,
  // where it was never looked for (remote-server-terminal).
  const remote = useIsRemoteRepo();

  const agents = selectEnabledAgents(agentsRaw);
  const availableAgents = agents.filter((a) => a.available);
  const selectedAgent =
    agents.find((agent) => agent.id === selectedAgentId && agent.available) ??
    availableAgents[0] ??
    null;
  const composedText = useMemo(() => composeAgentMessage(notes), [notes]);
  const text = dirty ? draft : composedText;

  useEffect(() => {
    if (!open) return;
    void loadAgents();
  }, [open, loadAgents]);

  if (!open) return null;

  const empty = text.trim().length === 0;
  const count = notes.length;
  const modelSelectId = "agent-message-model";
  const dialogTitle = t("notes.handOffTitle", { agent: selectedAgent?.name ?? t("notes.defaultAgent") });

  const dismiss = () => {
    setDraft("");
    setDirty(false);
    close();
  };

  // Close (and clear the edited draft) only once the text is on the clipboard:
  // a rejected or unavailable write must not throw the hand-off message away.
  const copy = async () => {
    if (empty) return;
    if (await copyText(text)) dismiss();
  };
  const send = () => {
    if (remote || empty || !selectedAgent) return;
    sendToTerminal(text, selectedAgent.command);
    dismiss();
  };

  return (
    <ModalFrame
      z={DIALOG_LAYER.Base}
      label={dialogTitle}
      panelClassName="w-[560px] max-w-full p-5"
      bare
      onDismiss={dismiss}
    >
      <div className="flex items-center gap-2">
        <DiamondIcon width={16} height={16} className="text-neutral-500" />
        <div className="text-[16px] font-semibold text-neutral-800 dark:text-neutral-100">
          {dialogTitle}
        </div>
      </div>
      <div className="mt-0.5 text-[12px] text-neutral-400">
        {t("notes.summary", { count })}
      </div>
      {/* Every pending comment, removable here — including ones whose lines
       * vanished after a diff refresh (orphaned), which otherwise have no UI. */}
      <div className="mt-3 max-h-28 space-y-0.5 overflow-auto rounded-lg border border-black/5 p-1 dark:border-white/5">
        {orderedNotes(notes).map((n) => (
          <div
            key={n.id}
            className="group/note flex items-center gap-2 rounded px-1.5 py-0.5 text-[12px] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
          >
            <span className="flex-none font-mono text-[11px] text-neutral-400">
              {basename(n.file)}:{n.lineRef}
            </span>
            <span className="min-w-0 flex-1 truncate text-neutral-600 dark:text-neutral-300">{n.body}</span>
            <button
              type="button"
              onClick={() => removeReviewNote(n.id)}
              title={t("notes.removeComment")}
              aria-label={t("notes.removeCommentAria", { file: n.file, lineRef: n.lineRef })}
              className="flex-none rounded p-0.5 text-neutral-400 opacity-0 transition hover:text-rose-500 focus:opacity-100 group-hover/note:opacity-100"
            >
              <CloseIcon width={12} height={12} />
            </button>
          </div>
        ))}
      </div>
      <textarea
        aria-label={t("notes.messageAria")}
        value={text}
        onChange={(e) => {
          setDraft(e.target.value);
          setDirty(true);
        }}
        spellCheck={false}
        className="mt-3 h-60 w-full resize-none overflow-auto rounded-xl border border-black/10 bg-black/[0.02] p-3.5 font-mono text-[12.5px] leading-relaxed text-neutral-700 outline-none focus:border-[color:var(--accent)] dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-200"
      />
      <div className="mt-3 flex items-center gap-2">
        {agents.length > 0 ? (
          <label className="mr-auto flex min-w-0 items-center gap-2 text-[12px] text-neutral-500 dark:text-neutral-400">
            <span id={`${modelSelectId}-label`}>{t("notes.model")}</span>
            <Select
              id={modelSelectId}
              aria-labelledby={`${modelSelectId}-label`}
              value={selectedAgent?.id ?? ""}
              onChange={(e) => setSelectedAgentId(e.target.value || null)}
              disabled={availableAgents.length === 0}
              className={cn(
                "h-9 max-w-[220px] rounded-lg border border-black/10 bg-white pl-3 text-[13px] font-medium text-neutral-700 dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-200",
                focusRing,
              )}
            >
              {availableAgents.length === 0 && (
                <option value="" disabled>
                  {t("notes.noAvailableAgents")}
                </option>
              )}
              {agents.map((agent) => (
                <option
                  key={agent.id}
                  value={agent.id}
                  disabled={!agent.available}
                  title={agent.available ? agent.command : t("notes.notFoundOnPath", { command: agent.command })}
                >
                  {agent.name}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <span className="mr-auto text-[12px] text-amber-600 dark:text-amber-400">
            {t("notes.noEnabledAgents")}
          </span>
        )}
        <button
          type="button"
          onClick={dismiss}
          className="h-9 rounded-lg px-4 text-[13px] text-neutral-600 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5"
        >
          {t("notes.cancel")}
        </button>
        <button
          type="button"
          onClick={copy}
          disabled={empty}
          className="h-9 rounded-lg border border-black/10 px-4 text-[13px] font-medium text-neutral-700 hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5"
        >
          {t("notes.copy")}
        </button>
        <button
          type="button"
          onClick={send}
          disabled={remote || empty || !selectedAgent}
          title={remote ? remoteUnavailableLabel() : undefined}
          className="h-9 rounded-lg bg-[color:var(--accent)] px-4 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-45"
        >
          {t("notes.send")}
        </button>
      </div>
    </ModalFrame>
  );
}
