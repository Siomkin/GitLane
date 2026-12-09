import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useDismiss } from "@/hooks/useDismiss";
import { ColumnsIcon } from "@/components/ui/icons";
import { GraphColumnsChecklist } from "./GraphColumnsChecklist";

/** Toolbar trigger button + anchored popover for customizing commit-history
 * columns. Renders no custom-state dot or badge: column visibility is a normal
 * user preference rather than an active filter. */
export function GraphColumnsPopover({
  open: controlledOpen,
  onOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const { t } = useTranslation("graph");
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const wrapperRef = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), wrapperRef);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        title={t("searchBar.columnsButton")}
        aria-label={t("searchBar.columnsButton")}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          "grid h-7 w-7 place-items-center rounded-md transition-colors",
          open
            ? "bg-[var(--accent-soft)] text-[color:var(--accent)]"
            : "hover:bg-black/5 dark:hover:bg-white/5",
        )}
      >
        <ColumnsIcon className="h-4 w-4" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-1.5 rounded-xl border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.42)] dark:border-white/10 dark:bg-neutral-800"
          style={{ animation: "gp-pop .12s ease-out" }}
        >
          <GraphColumnsChecklist variant="popover" />
        </div>
      )}
    </div>
  );
}
