import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDismiss } from "@/hooks/useDismiss";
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
  const wrapRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, close, wrapRef);

  const toggle = () => {
    if (!open) onOpen?.();
    setOpen((prev) => !prev);
  };

  const { view, busy } = actions;

  return (
    <div ref={wrapRef} className="relative flex items-center">
      <ToolbarAction
        label={t("actionBar.recover")}
        icon={<ClockIcon />}
        onClick={toggle}
        disabled={disabled}
        active={open}
        title={view.triggerTitle}
      />
      {view.hasActionableStep && !disabled && (
        <span
          aria-hidden
          data-merge-history-dot=""
          className="pointer-events-none absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-[color:var(--accent)] opacity-50 ring-2 ring-white dark:ring-neutral-900"
        />
      )}
      {open && (
        <MergeHistoryPopover
          view={view}
          busy={busy}
          onBack={actions.runMergeBack}
          onForward={actions.runMergeForward}
          onSelectStep={actions.jumpToStep}
          onOpenRecovery={onOpenRecovery}
          onClose={close}
        />
      )}
    </div>
  );
};
