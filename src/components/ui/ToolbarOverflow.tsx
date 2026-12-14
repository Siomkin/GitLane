import { useRef, useState, type ReactNode } from "react";
import { useDismiss } from "@/hooks/useDismiss";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";

/** Shared `…` overflow popover for narrow workspace headers. Conditionally mount
 * this component only while overflow is active so widening or switching modes
 * unmounts it, resetting open state and tearing down the Escape dismissal hook.
 *
 * Expects its nearest positioned (`relative`) ancestor to be the full header
 * bar so the popover anchors to the header's right edge and clamps within it.
 * Pass a render function when an action launches another surface and should
 * close the popover first. */
export function ToolbarOverflow({
  label,
  size = "sm",
  edgeInset = "md",
  className,
  children,
}: {
  label: string;
  /** `sm` (`h-7 w-7`) fits ReviewHeader / InspectHeader; `md` (`h-8 w-8`) fits ChangesWorkspace / StackedReview. */
  size?: "sm" | "md";
  /** Matches the header's horizontal padding (`md` = `px-4`, `sm` = `px-3`). */
  edgeInset?: "sm" | "md";
  className?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    // Return focus to the persistent trigger before a launched modal captures
    // `document.activeElement` for its focus-trap return target.
    triggerRef.current?.focus();
  };

  useDismiss(
    open,
    (reason) => {
      if (reason === "escape") close();
      else setOpen(false);
    },
    ref,
  );

  return (
    <div ref={ref} className="shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={cn(
          "flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-black/10 text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
          size === "sm" ? "h-7 w-7" : "h-8 w-8",
          open && "bg-black/5 dark:bg-white/10",
          focusRing,
        )}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
          <circle cx="5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="19" cy="12" r="1.6" />
        </svg>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={cn(
            "gp-pop absolute top-[calc(100%+4px)] z-50 w-64 rounded-xl border border-black/10 bg-white p-3 shadow-[0_22px_50px_-10px_rgba(0,0,0,0.45)] dark:border-white/10 dark:bg-neutral-800",
            edgeInset === "sm"
              ? "right-3 max-w-[calc(100%-1.5rem)]"
              : "right-4 max-w-[calc(100%-2rem)]",
            className,
          )}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}
