// Global settings modal shell: owns the dialog chrome and sidebar navigation,
// and routes the active tab to one of the global panels under `settings/`
// (Appearance, Identities, AI Agents, Terminal Agents, Prompts, About). It holds no
// settings-domain logic itself — each panel owns its presentation and store
// wiring. Per-repo config (Identity, Remotes) lives in the separate
// `RepoSettingsModal`, opened from the toolbar. Open/active-tab state comes
// from `useUi`.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { DIALOG_LAYER, ModalFrame } from "./overlays/dialogs/frame";
import { overlayOpenDialogs, useUi, type SettingsTab } from "@/store/ui";
import { useTerminalAgents } from "@/store/terminalAgents";
import { useAcpAgents } from "@/store/acpAgents";
import { useExternalEditors } from "@/store/externalEditors";
import { useUpdates } from "@/store/updates";
import { useRepo } from "@/store/repo";
import { repoSlug } from "@/lib/paths";
import { ArrowLeftIcon, GitLaneMarkIcon, RepoBookIcon } from "@/components/ui/icons";
import { SettingsLinkCard } from "./SettingsLinkCard";
import { TerminalAgentsSettings } from "@/features/terminal/TerminalAgentsSettings";
import { AiAgentsSettings } from "@/features/agents/AiAgentsSettings";
import { AgentPromptsSettings } from "@/features/agents/AgentPromptsSettings";
import { ExternalEditorsSettings } from "@/features/external-editors";
import { GeneralPanel } from "./settings/GeneralPanel";
import { AccountsPanel } from "./settings/accounts-panel";
import { IdentitiesPanel } from "./settings/identities-panel";
import { ShortcutsPanel } from "./settings/shortcuts-panel";
import { AboutPanel } from "./settings/AboutPanel";
import { SshConnectionsPanel } from "./settings/SshConnectionsPanel";

const TITLE_ID = "settings-modal-title";

type NavGroupKey = "accountsAndIdentities" | "ai" | "application";

// Accounts & identities lead the nav in their own group — they're the two
// halves of the identity model (accounts authenticate, identities author),
// distinct from app-level preferences.
const NAV: { key: SettingsTab; group: NavGroupKey }[] = [
  { key: "accounts", group: "accountsAndIdentities" },
  { key: "identities", group: "accountsAndIdentities" },
  { key: "ssh", group: "accountsAndIdentities" },
  { key: "agents", group: "ai" },
  { key: "terminal", group: "ai" },
  { key: "prompts", group: "ai" },
  { key: "general", group: "application" },
  { key: "editors", group: "application" },
  { key: "shortcuts", group: "application" },
  { key: "about", group: "application" },
];

export function SettingsModal() {
  const { t } = useTranslation("settings");
  const open = useUi((s) => s.settingsOpen);
  const close = useUi((s) => s.closeSettings);
  const tab = useUi((s) => s.settingsTab);
  const setTab = useUi((s) => s.setSettingsTab);
  const enabledAgentCount = useTerminalAgents((s) => s.agents.filter((a) => a.enabled).length);
  const enabledAiAgentCount = useAcpAgents((s) => s.agents.filter((a) => a.enabled).length);
  const availableEditorCount = useExternalEditors(
    (s) => s.editors.filter((e) => e.enabled && e.available).length,
  );
  const version = useUpdates((s) => s.version);
  const summary = useRepo((s) => s.summary);
  const forge = useRepo((s) => s.forge);
  const openRepoSettings = useUi((s) => s.openRepoSettings);
  const settingsReturn = useUi((s) => s.settingsReturn);
  const returnToRepoSettings = useUi((s) => s.returnToRepoSettings);
  // A confirm/prompt/sign-in dialog renders as an App-level sibling at the same
  // z-layer, outside our own `ModalFrame`. Yield dismissal AND the focus trap
  // while one is open, so its Escape / backdrop click doesn't also tear down
  // Settings (dropping the terminal editor's unsaved draft) and the two
  // document-level traps don't fight — provider OAuth is launched from inside
  // Settings. Any modal dialog counts, from the dialogs slice's own list.
  const overlayBlocking = useUi(overlayOpenDialogs);
  if (!open) return null;

  const groups = NAV.reduce<Record<NavGroupKey, typeof NAV>>((acc, item) => {
    (acc[item.group] ??= []).push(item);
    return acc;
  }, {} as Record<NavGroupKey, typeof NAV>);

  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      labelledBy={TITLE_ID}
      bare
      panelClassName="flex h-[min(84vh,880px)] min-h-[420px] w-[min(88vw,1240px)] min-w-[640px] max-w-[94vw] overflow-hidden"
      active={!overlayBlocking}
      onDismiss={close}
    >
      <nav className="flex w-[232px] flex-none flex-col border-r border-black/10 bg-black/[0.03] px-3 py-[18px] dark:border-white/10 dark:bg-white/[0.04]">
        <div className="flex items-center gap-[11px] px-2 pb-4">
          <span className="grid h-[34px] w-[34px] place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[color:var(--accent)]">
            ⚙
          </span>
          <span id={TITLE_ID} className="text-[17px] font-bold text-neutral-800 dark:text-neutral-100">
            {t("title")}
          </span>
        </div>
        {/* At the top, like Repository settings' "App settings" card. */}
        {summary && (
          <SettingsLinkCard
            className="mb-3"
            icon={RepoBookIcon}
            title={t("repoSettingsLink")}
            subtitle={repoSlug(forge?.webUrl, summary.workdir)}
            onClick={() => {
              close();
              openRepoSettings();
            }}
          />
        )}
        <div className="flex flex-1 flex-col gap-0.5 overflow-auto">
          {(Object.entries(groups) as [NavGroupKey, typeof NAV][]).map(([group, items]) => (
            <div key={group} className="flex flex-col gap-1">
              <div className="px-[11px] pb-1.5 pt-3 text-[10.5px] font-semibold tracking-[0.08em] text-neutral-400/80 dark:text-neutral-500">
                {t(`nav.groups.${group}`)}
              </div>
              {items.map((item) => (
                <button type="button"
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  aria-current={tab === item.key ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-[11px] py-2 text-left text-[13px]",
                    tab === item.key
                      ? "bg-black/[0.05] font-semibold text-neutral-800 dark:bg-white/[0.06] dark:text-neutral-100"
                      : "text-neutral-600 hover:bg-black/5 hover:text-neutral-800 dark:text-neutral-300 dark:hover:bg-white/5 dark:hover:text-neutral-100",
                    focusRing,
                  )}
                >
                  <span className="flex-1">{t(`nav.items.${item.key}`)}</span>
                  {item.key === "agents" && enabledAiAgentCount > 0 && (
                    <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-black/[0.06] px-1.5 text-[11px] font-semibold tabular-nums text-neutral-500 dark:bg-white/10 dark:text-neutral-400">
                      {enabledAiAgentCount}
                    </span>
                  )}
                  {item.key === "terminal" && enabledAgentCount > 0 && (
                    <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-black/[0.06] px-1.5 text-[11px] font-semibold tabular-nums text-neutral-500 dark:bg-white/10 dark:text-neutral-400">
                      {enabledAgentCount}
                    </span>
                  )}
                  {item.key === "editors" && availableEditorCount > 0 && (
                    <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-black/[0.06] px-1.5 text-[11px] font-semibold tabular-nums text-neutral-500 dark:bg-white/10 dark:text-neutral-400">
                      {availableEditorCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
        <button type="button"
          onClick={() => setTab("about")}
          title={t("aboutTooltip")}
          className={cn(
            "mt-2 flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300",
            focusRing,
          )}
        >
          <GitLaneMarkIcon className="h-3.5 w-3.5" />
          <span>GitLane {version || "—"}</span>
        </button>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-none items-center justify-end px-4 pt-3.5">
          {/* Only for the repository the hand-off came from (a repo switch hides it). */}
          {settingsReturn && settingsReturn.repoPath === summary?.path && (
            <button type="button"
              onClick={returnToRepoSettings}
              className={cn(
                "mr-auto ml-5 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px] font-medium text-[color:var(--accent)] hover:bg-black/5 dark:hover:bg-white/5",
                focusRing,
              )}
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              {t("backToRepo", { repoName: settingsReturn.repoName })}
            </button>
          )}
          <button type="button"
            onClick={close}
            aria-label={t("closeAria")}
            className={cn(
              "rounded-lg px-2.5 py-1 text-[17px] text-neutral-500 hover:bg-black/5 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-white/5 dark:hover:text-neutral-100",
              focusRing,
            )}
          >
            ✕
          </button>
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 px-9 pt-1",
            tab === "terminal" || tab === "agents" || tab === "prompts" || tab === "editors"
              ? "overflow-hidden pb-0"
              : "overflow-auto pb-9",
          )}
        >
          {tab === "general" && <GeneralPanel />}
          {tab === "accounts" && <AccountsPanel />}
          {tab === "identities" && <IdentitiesPanel />}
          {tab === "ssh" && <SshConnectionsPanel />}
          {tab === "agents" && <AiAgentsSettings />}
          {tab === "terminal" && <TerminalAgentsSettings />}
          {tab === "prompts" && <AgentPromptsSettings />}
          {tab === "editors" && <ExternalEditorsSettings />}
          {tab === "shortcuts" && <ShortcutsPanel />}
          {tab === "about" && <AboutPanel />}
        </div>
      </div>
    </ModalFrame>
  );
}
