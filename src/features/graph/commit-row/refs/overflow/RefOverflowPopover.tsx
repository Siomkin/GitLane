import { useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useUi } from "@/store/ui";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  type PopoverChangeEventDetails,
} from "@/components/ui/popover";
import { POPUP_TOKEN_SURFACE } from "@/components/ui/popup";
import { shouldCancelPopoverDismiss } from "./overflowDismissal";
import { RefOverflowPopoverBody, type OverflowClusterModel } from "./RefOverflowPopoverBody";
import { useOverflowDrag } from "./useOverflowDrag";

export type { OverflowClusterModel };

/** Clickable `+N` overflow trigger paired with a shadcn/ui (Base UI) popover
 * listing every ref and detached worktree on a commit, grouped into Branches,
 * Tags, and Worktrees. Delegates drag-specific presentation to `useOverflowDrag`. */
export function RefOverflowPopover({
  cluster,
  open,
  expandedBase,
  anchorRef,
  onOpenChange,
  onToggleGroup,
}: {
  cluster: OverflowClusterModel;
  open: boolean;
  expandedBase: string | null;
  anchorRef: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
  onToggleGroup: (base: string) => void;
}) {
  const { t } = useTranslation("graph");
  const popupRef = useRef<HTMLDivElement>(null);
  const triggerLabel = t("rows.refOverflow.triggerAriaLabel", { count: cluster.overflowCount });
  const drag = useOverflowDrag({ open, popupRef, anchorRef, onOpenChange });

  const handleOpenChange = (nextOpen: boolean, eventDetails: PopoverChangeEventDetails) => {
    if (
      !nextOpen &&
      shouldCancelPopoverDismiss(eventDetails, anchorRef.current, useUi.getState().menu !== null)
    ) {
      eventDetails.cancel();
      return;
    }
    if (!nextOpen) drag.onPopoverClose();
    onOpenChange(nextOpen);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      {cluster.overflowCount > 0 && (
        <PopoverTrigger
          render={
            <button
              type="button"
              data-testid="ref-overflow-trigger"
              aria-label={triggerLabel}
              title={triggerLabel}
              className={cn(
                "flex h-[22px] shrink-0 cursor-pointer select-none items-center whitespace-nowrap rounded-md border px-1.5 font-mono text-[11px] font-semibold outline-none transition-colors",
                "border-[var(--chipBd)] bg-[var(--chip)] text-[var(--text2)] hover:border-[var(--border3)] hover:bg-[var(--btnHover)] hover:text-[var(--text)]",
                "focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                "data-popup-open:border-[var(--accent)]/40 data-popup-open:bg-[var(--accent-soft)] data-popup-open:text-[var(--accent)]",
              )}
              onPointerEnter={drag.onTriggerPointerEnter}
              onPointerLeave={drag.onTriggerPointerLeave}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") e.stopPropagation();
              }}
            />
          }
        >
          +{cluster.overflowCount}
        </PopoverTrigger>
      )}
      <PopoverContent
        ref={popupRef}
        data-testid="ref-overflow-popover"
        anchor={cluster.overflowCount === 0 ? anchorRef : undefined}
        positionerClassName={cn("z-40", drag.isPassThrough && "pointer-events-none")}
        className={cn(
          POPUP_TOKEN_SURFACE,
          "w-[304px] max-w-[calc(100vw-16px)] p-3",
          drag.isPassThrough && "pointer-events-none opacity-0",
        )}
        onPointerEnter={drag.onContentPointerEnter}
        onPointerLeave={drag.onContentPointerLeave}
        // Portals bubble synthetic events through the React tree to CommitRow;
        // isolate clicks, double-clicks, context menus, and keystrokes here so
        // interacting with the popover never selects the underlying row.
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <RefOverflowPopoverBody
          cluster={cluster}
          expandedBase={expandedBase}
          onToggleGroup={onToggleGroup}
        />
      </PopoverContent>
    </Popover>
  );
}
