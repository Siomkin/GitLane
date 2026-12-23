// The row header's "…" actions menu: configure/save, add another profile, copy
// the adapter's install command, remove.

import { useTranslation } from "react-i18next";
import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { AcpAdapter, AcpAgent } from "@/lib/api";

export function AgentOverflowMenu({
  agent,
  adapter,
  canAddAnother,
  editing,
  dirty,
  onEdit,
  onCollapse,
  onSave,
  onAddAnother,
  onDelete,
}: {
  agent: AcpAgent;
  adapter: AcpAdapter | undefined;
  canAddAnother: boolean;
  editing: boolean;
  dirty: boolean;
  onEdit: () => void;
  onCollapse: () => void;
  onSave: () => void;
  onAddAnother: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation("terminal");
  const { copied, copy } = useCopyFeedback();

  const itemCls =
    "w-full rounded-lg px-3 h-9 flex items-center text-left text-[13px] text-neutral-700 data-highlighted:bg-black/[0.05] dark:text-neutral-200 dark:data-highlighted:bg-white/[0.07]";

  return (
    <Menu>
      <MenuTrigger
        aria-label={t("aiAgents.actionsFor", { label: agent.name.trim() || t("terminalAgents.fallbackLabel") })}
        className={cn(
          "grid h-8 w-8 place-items-center rounded-lg text-neutral-400 transition hover:bg-black/[0.05] hover:text-neutral-700 dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-200",
          focusRing,
        )}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden>
          <circle cx="5" cy="12" r="1.7" />
          <circle cx="12" cy="12" r="1.7" />
          <circle cx="19" cy="12" r="1.7" />
        </svg>
      </MenuTrigger>
      <MenuContent sideOffset={4} className="w-[232px] p-1">
        <MenuItem
          className={itemCls}
          onClick={() => {
            if (!editing) onEdit();
            else if (dirty) onSave();
            else onCollapse();
          }}
        >
          {editing ? (dirty ? t("aiAgents.menuSave") : t("aiAgents.menuClose")) : t("aiAgents.menuConfigure")}
        </MenuItem>
        <MenuItem
          disabled={!canAddAnother || !agent.command.trim()}
          title={
            canAddAnother
              ? t("aiAgents.addAnotherProfileTitle")
              : t("aiAgents.addAnotherProfileDisabledTitle")
          }
          className={cn(itemCls, "data-disabled:opacity-45")}
          onClick={onAddAnother}
        >
          {t("aiAgents.addAnotherProfile")}
        </MenuItem>
        {adapter?.install ? (
          <MenuItem
            closeOnClick={false}
            className={itemCls}
            onClick={() => {
              void copy(adapter.install);
            }}
          >
            {copied ? t("aiAgents.copied") : t("aiAgents.copyInstallCommand")}
          </MenuItem>
        ) : null}
        <MenuItem
          className="flex h-9 w-full items-center rounded-lg px-3 text-left text-[13px] text-rose-600 data-highlighted:bg-rose-500/10 dark:text-rose-400"
          onClick={onDelete}
        >
          {t("aiAgents.remove")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
