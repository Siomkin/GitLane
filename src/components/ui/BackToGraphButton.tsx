import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { ShortcutHint } from "./ShortcutHint";

/** Shared "Back to commit graph" header button used across diff, changes, and
 * stacked-review workspaces. Callers own navigation and guarded-exit logic. */
export function BackToGraphButton({
  label,
  title,
  compact = false,
  size = "sm",
  onClick,
}: {
  label: string;
  title: string;
  compact?: boolean;
  /** `sm` (`h-7`) fits ReviewHeader; `md` (`h-8`) fits ChangesWorkspace / StackedReview. */
  size?: "sm" | "md";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn(
        "flex flex-none items-center whitespace-nowrap rounded-lg border border-black/10 text-[12px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
        size === "sm" ? "h-7" : "h-8",
        compact ? "aspect-square justify-center px-0" : "gap-1.5 px-2.5",
        focusRing,
      )}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="h-3 w-3 shrink-0"
        aria-hidden="true"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
      {!compact && (
        <>
          {label}
          <ShortcutHint keys={["Esc"]} />
        </>
      )}
    </button>
  );
}
