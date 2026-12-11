// Keyboard shortcuts reference and customizer (GL-346 / #709). Rendered from
// the registry in `lib/shortcuts` merged with persisted `useUi` overrides so
// bindings displayed here stay in lockstep with the global dispatcher.

import { useTranslation } from "react-i18next";

import { cn } from "@/lib/cn";
import { isMac } from "@/lib/platform";
import { SHORTCUTS, ShortcutScope, defaultKeysFor, type ShortcutId } from "@/lib/shortcuts";
import { focusRing } from "@/lib/ui";
import { useUi } from "@/store/ui";
import { SectionLabel } from "@/components/chrome/settings/controls";
import { ShortcutRow } from "./ShortcutRow";
import { useShortcutRecorder } from "./useShortcutRecorder";

const SCOPE_ORDER: ShortcutScope[] = [
  ShortcutScope.Global,
  ShortcutScope.History,
  ShortcutScope.Changes,
  ShortcutScope.Editor,
  ShortcutScope.Dialogs,
];

export function ShortcutsPanel() {
  const { t } = useTranslation("settings");
  const shortcutOverrides = useUi((s) => s.shortcutOverrides);
  const setShortcutOverride = useUi((s) => s.setShortcutOverride);
  const resetShortcutOverride = useUi((s) => s.resetShortcutOverride);
  const resetAllShortcutOverrides = useUi((s) => s.resetAllShortcutOverrides);

  const recorder = useShortcutRecorder({
    isMac,
    overrides: shortcutOverrides,
    onAssign: (id, keys, replaceConflictId) =>
      setShortcutOverride(id, keys, isMac, replaceConflictId),
    onReset: (id) => resetShortcutOverride(id, isMac),
  });

  // A shortcut can be macOS-only; skip it where it isn't offered. Check default
  // keys (not effective keys) so explicitly unassigned shortcuts stay visible.
  const available = SHORTCUTS.filter((shortcut) => defaultKeysFor(shortcut, isMac) !== null);
  const hasOverrides = Object.keys(shortcutOverrides).length > 0;

  const handleResetRow = (id: ShortcutId) => {
    recorder.cancel();
    resetShortcutOverride(id, isMac);
  };

  const handleResetAll = () => {
    recorder.cancel();
    resetAllShortcutOverrides();
  };

  return (
    <div className="max-w-[660px]">
      <div className="mb-[26px] flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-1 text-[19px] font-bold text-neutral-800 dark:text-neutral-100">
            {t("shortcuts.title")}
          </div>
          <div className="text-[13px] text-neutral-500 dark:text-neutral-400">
            {t(isMac ? "shortcuts.subtitleMac" : "shortcuts.subtitleOther")}
          </div>
        </div>

        {hasOverrides && (
          <button
            type="button"
            onClick={handleResetAll}
            className={cn(
              "mt-0.5 inline-flex h-8 shrink-0 items-center rounded-lg border border-black/10 bg-black/[0.03] px-3 text-[12px] font-medium text-neutral-700 transition-colors hover:bg-black/[0.07] dark:border-white/10 dark:bg-white/[0.05] dark:text-neutral-200 dark:hover:bg-white/[0.1]",
              focusRing,
            )}
          >
            {t("shortcuts.resetAll")}
          </button>
        )}
      </div>

      {SCOPE_ORDER.map((scope) => {
        const rows = available.filter((shortcut) => shortcut.scope === scope);
        if (rows.length === 0) return null;
        return (
          <div key={scope} className="mb-6">
            <SectionLabel>{t(`shortcuts.scopes.${scope}`).toUpperCase()}</SectionLabel>
            <div className="overflow-hidden rounded-xl border border-black/10 dark:border-white/10">
              {rows.map((shortcut, index) => (
                <ShortcutRow
                  key={shortcut.id}
                  shortcut={shortcut}
                  index={index}
                  isMac={isMac}
                  overrides={shortcutOverrides}
                  isRecording={recorder.recordingId === shortcut.id}
                  pendingConflict={
                    recorder.pendingConflict?.targetId === shortcut.id
                      ? recorder.pendingConflict
                      : null
                  }
                  onStartRecording={recorder.startRecording}
                  onReset={handleResetRow}
                  onConfirmReplace={recorder.confirmReplace}
                  onChooseAnother={recorder.chooseAnother}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
