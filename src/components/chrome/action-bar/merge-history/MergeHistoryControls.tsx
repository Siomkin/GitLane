import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ClockIcon } from "@/components/ui/icons";
import { ToolbarAction } from "@/components/chrome/action-bar/ToolbarAction";
import { MergeHistoryPopover } from "./MergeHistoryPopover";
import type { MergeHistoryActions } from "./useMergeHistoryActions";

export interface MergeHistoryControlsProps {
  actions: MergeHistoryActions;
  disabled: boolean;
  onOpenRecovery: () => void;
  onOpen?: () => void;
}

/** Unified Recover toolbar button (Variant D): zero extra toolbar icons. Shows
 * a subtle accent dot when a local merge Back or Forward step is ready, and
 * opens the viewport-bounded popover with Back/Forward, step history, and
 * "Open full Reflog recovery…". */
export const MergeHistoryControls = ({
  actions,
  disabled,
  onOpenRecovery,
  onOpen,
}: MergeHistoryControlsProps) => {
  const { t } = useTranslation("chrome");
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const handleOpenChange = (next: boolean) => {
    if (next) onOpen?.();
    setOpen(next);
  };

  const { view, busy } = actions;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <div className="relative flex items-center">
        <PopoverTrigger
          disabled={disabled}
          render={
            <ToolbarAction
              label={t("actionBar.recover")}
              icon={<ClockIcon />}
              active={open}
              title={view.triggerTitle}
            />
          }
        />
        {view.hasActionableStep && !disabled && (
          <span
            aria-hidden
            data-merge-history-dot=""
            className="pointer-events-none absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-[color:var(--accent)] opacity-50 ring-2 ring-white dark:ring-neutral-900"
          />
        )}
      </div>
      <MergeHistoryPopover
        view={view}
        busy={busy}
        onBack={actions.runMergeBack}
        onForward={actions.runMergeForward}
        onSelectStep={actions.jumpToStep}
        onOpenRecovery={onOpenRecovery}
        onClose={close}
      />
    </Popover>
  );
};
