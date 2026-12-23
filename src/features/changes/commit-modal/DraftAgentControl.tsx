// The composer's compact "Draft / Improve" affordance (commit panel redesign):
// one control that both picks the in-app (ACP) agent and starts the draft. The
// last-used agent is highlighted with a check so the button reads as "draft
// with <agent>" at a glance.

import { useTranslation } from "react-i18next";
import type { AcpAgent } from "@/lib/api";
import { AgentActionControl } from "@/features/changes/agent-run/AgentActionControl";

export function DraftAgentControl({
  agents,
  activeAgentId,
  improve,
  disabled,
  disabledTitle,
  onPick,
}: {
  /** The enabled in-app ACP agents. */
  agents: AcpAgent[];
  /** Id of the agent last used to draft, shown as the active choice. */
  activeAgentId: string | null;
  /** True once a message exists — the affordance flips from Draft to Improve. */
  improve: boolean;
  disabled: boolean;
  disabledTitle: string;
  onPick: (agent: AcpAgent) => void;
}) {
  const { t } = useTranslation("changes");
  const label = improve ? t("composer.improve") : t("composer.draft");
  return (
    <AgentActionControl
      agents={agents}
      activeAgentId={activeAgentId}
      label={label}
      actionTitle={t("composer.draftActionTitle", { label })}
      menuLabel={t("composer.draftMenuLabel", { label })}
      menuAriaLabel={t("composer.draftMenuAria", { label })}
      disabled={disabled}
      disabledTitle={disabledTitle}
      onPick={onPick}
    />
  );
}
