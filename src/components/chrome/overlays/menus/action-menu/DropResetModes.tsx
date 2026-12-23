import { cn } from "@/lib/cn";
import { MenuItem } from "@/components/ui/menu";
import type { ResetModeAction } from "@/components/chrome/overlays/menus/resetSubmenu";

/** Expanded soft/mixed/hard reset mode rows rendered inside the same unified
 * block as the Reset `DropActionRow`. Labels align flush with the verb text
 * above (`px-2` + `28px` tile + `10px` gap = `46px`). */
export function DropResetModes({ modes }: { modes: ResetModeAction[] }) {
  return (
    <div className="border-t border-black/5 py-1 dark:border-white/5">
      {modes.map((mode) => {
        const reasonId = mode.disabledReason ? `reset-mode-reason-${mode.mode}` : undefined;
        return (
          <MenuItem
            key={mode.mode}
            closeOnClick={false}
            label={mode.label}
            disabled={mode.disabled}
            aria-label={mode.label}
            aria-describedby={reasonId}
            title={mode.disabledReason ?? undefined}
            onClick={mode.confirm}
            className={cn(
              "flex w-full flex-col justify-center pl-[46px] pr-2.5 text-left text-[13px]",
              mode.disabledReason ? "min-h-10 py-1.5" : "h-8",
              mode.disabled
                ? "cursor-not-allowed text-neutral-400 data-highlighted:bg-black/[0.03] dark:text-neutral-500 dark:data-highlighted:bg-white/[0.03]"
                : mode.danger
                  ? "text-rose-600 data-highlighted:bg-rose-500/10 dark:text-rose-400"
                  : "text-neutral-700 data-highlighted:bg-black/5 dark:text-neutral-200 dark:data-highlighted:bg-white/5",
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
          </MenuItem>
        );
      })}
    </div>
  );
}
