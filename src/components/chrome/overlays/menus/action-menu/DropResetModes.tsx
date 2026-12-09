import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { ResetModeAction } from "@/components/chrome/overlays/menus/resetSubmenu";

/** Expanded soft/mixed/hard reset mode tray rendered directly beneath the
 * Reset `DropActionRow`. Labels align flush with the verb text above (`px-2` +
 * `28px` tile + `10px` gap = `46px`) and use rounded geometry matching the
 * padded `ActionMenu` container. */
export function DropResetModes({ modes }: { modes: ResetModeAction[] }) {
  return (
    <div className="mt-1 rounded-lg border border-black/5 bg-black/[0.025] py-1 dark:border-white/5 dark:bg-white/[0.03]">
      {modes.map((mode) => {
        const reasonId = mode.disabledReason ? `reset-mode-reason-${mode.mode}` : undefined;
        return (
          <button
            key={mode.mode}
            type="button"
            role="menuitem"
            disabled={mode.disabled}
            aria-label={mode.label}
            aria-describedby={reasonId}
            title={mode.disabledReason ?? undefined}
            onClick={mode.disabled ? undefined : mode.confirm}
            className={cn(
              "flex w-full flex-col justify-center pl-[46px] pr-2.5 text-left text-[13px]",
              focusRing,
              mode.disabledReason ? "min-h-10 py-1.5" : "h-8",
              mode.disabled
                ? "cursor-not-allowed text-neutral-400 dark:text-neutral-500"
                : mode.danger
                  ? "text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                  : "text-neutral-700 hover:bg-black/5 dark:text-neutral-200 dark:hover:bg-white/5",
            )}
          >
            <span>{mode.label}</span>
            {mode.disabledReason && (
              <span
                id={reasonId}
                className="mt-0.5 whitespace-normal text-[11px] leading-4 text-neutral-500 dark:text-neutral-400"
              >
                {mode.disabledReason}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
