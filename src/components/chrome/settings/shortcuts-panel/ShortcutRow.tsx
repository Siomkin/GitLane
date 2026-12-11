import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import {
  bindingParts,
  formatKeys,
  isCustomizableShortcut,
  keysParts,
  type Shortcut,
  type ShortcutId,
  type ShortcutOverrides,
} from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { ResetIcon, WarningIcon } from "@/components/ui/icons";
import { ShortcutHint } from "@/components/ui/ShortcutHint";
import type { PendingShortcutConflict } from "./useShortcutRecorder";

interface ShortcutRowProps {
  shortcut: Shortcut;
  index: number;
  isMac: boolean;
  overrides: ShortcutOverrides;
  isRecording: boolean;
  pendingConflict: PendingShortcutConflict | null;
  onStartRecording: (id: ShortcutId) => void;
  onReset: (id: ShortcutId) => void;
  onConfirmReplace: () => void;
  onChooseAnother: () => void;
}

export function ShortcutRow({
  shortcut,
  index,
  isMac,
  overrides,
  isRecording,
  pendingConflict,
  onStartRecording,
  onReset,
  onConfirmReplace,
  onChooseAnother,
}: ShortcutRowProps) {
  const { t } = useTranslation("settings");
  const customizable = isCustomizableShortcut(shortcut);
  const modified =
    customizable && Object.prototype.hasOwnProperty.call(overrides, shortcut.id);
  const parts = bindingParts(shortcut, isMac, overrides);
  const unassigned = customizable && parts.length === 0;
  const active = isRecording || pendingConflict !== null;
  const description = t(`shortcuts.items.${shortcut.id}`);

  const conflictTarget = pendingConflict
    ? t(`shortcuts.items.${pendingConflict.conflict.shortcut.id}`)
    : "";
  const conflictChord = pendingConflict ? formatKeys(pendingConflict.candidate, isMac) : "";

  return (
    <div
      className={cn(
        index > 0 && "border-t border-black/5 dark:border-white/5",
        active && "bg-[var(--accent-soft)]",
      )}
    >
      <div className="flex items-center gap-3 px-4 py-2.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "text-[13px]",
                customizable
                  ? "text-neutral-700 dark:text-neutral-300"
                  : "text-neutral-500 dark:text-neutral-400",
              )}
            >
              {description}
            </span>
            {modified && !active && (
              <span className="inline-flex items-center rounded border border-[color:var(--accent)]/40 bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[color:var(--accent)]">
                {t("shortcuts.modified")}
              </span>
            )}
          </span>
          {isRecording && !pendingConflict && (
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {t("shortcuts.recordingHint")}
            </span>
          )}
        </span>

        {customizable ? (
          <span className="flex shrink-0 items-center gap-2">
            {modified && !active && (
              <button
                type="button"
                aria-label={t("shortcuts.resetItem", { item: description })}
                title={t("shortcuts.resetItem", { item: description })}
                onClick={() => onReset(shortcut.id)}
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-md border border-black/10 bg-black/[0.03] text-neutral-500 transition-colors hover:bg-black/[0.07] hover:text-neutral-800 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-neutral-100",
                  focusRing,
                )}
              >
                <ResetIcon className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              aria-label={t("shortcuts.editAriaLabel", { item: description })}
              aria-pressed={active}
              onClick={() => onStartRecording(shortcut.id)}
              className={cn(
                "inline-flex min-h-[28px] items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] transition-colors",
                active
                  ? "border-[color:var(--accent)] bg-white text-[color:var(--accent)] ring-2 ring-[var(--accent-soft)] dark:bg-neutral-900"
                  : unassigned
                    ? "border-dashed border-black/20 bg-transparent italic text-neutral-400 hover:border-black/35 hover:text-neutral-600 dark:border-white/20 dark:text-neutral-500 dark:hover:border-white/35 dark:hover:text-neutral-300"
                    : "border-transparent bg-transparent hover:border-black/15 hover:bg-black/[0.04] dark:hover:border-white/15 dark:hover:bg-white/[0.06]",
                focusRing,
              )}
            >
              {pendingConflict ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden />
                  <ShortcutHint keys={keysParts(pendingConflict.candidate, isMac)} size="md" />
                </>
              ) : isRecording ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden />
                  <span className="font-medium">{t("shortcuts.recording")}</span>
                </>
              ) : unassigned ? (
                <span>{t("shortcuts.notSet")}</span>
              ) : (
                <ShortcutHint keys={parts} size="md" />
              )}
            </button>
          </span>
        ) : (
          <ShortcutHint keys={parts} size="md" />
        )}
      </div>

      {pendingConflict && (
        <div className="px-4 pb-3 pt-1">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 dark:border-amber-400/35 dark:bg-amber-400/10"
          >
            <WarningIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className="text-[12px] leading-snug text-neutral-800 dark:text-neutral-100">
                {pendingConflict.conflict.replaceable
                  ? t("shortcuts.conflictReplaceable", {
                      chord: conflictChord,
                      target: conflictTarget,
                    })
                  : t("shortcuts.conflictFixed", {
                      chord: conflictChord,
                      target: conflictTarget,
                    })}
              </p>
              <div className="flex items-center gap-2">
                {pendingConflict.conflict.replaceable && (
                  <button
                    type="button"
                    onClick={onConfirmReplace}
                    className={cn(
                      "inline-flex h-7 items-center rounded-md bg-[var(--accent)] px-2.5 text-[12px] font-semibold text-white transition hover:brightness-110",
                      focusRing,
                    )}
                  >
                    {t("shortcuts.replace")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onChooseAnother}
                  className={cn(
                    "inline-flex h-7 items-center rounded-md border border-black/15 bg-white px-2.5 text-[12px] font-medium text-neutral-700 transition-colors hover:bg-black/[0.04] dark:border-white/15 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-white/[0.08]",
                    focusRing,
                  )}
                >
                  {t("shortcuts.chooseAnother")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
