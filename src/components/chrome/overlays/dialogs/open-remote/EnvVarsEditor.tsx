import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { SshEnvVar } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { PlusIcon, TrashIcon, WarningIcon } from "@/components/ui/icons";
import { MAX_ENV_VARS } from "./model";

const inputClass = cn(
  "h-8 rounded-lg border border-black/10 bg-transparent px-2.5 font-mono text-[12.5px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] disabled:opacity-60 dark:border-white/10 dark:text-neutral-100",
  focusRing,
);
const labelClass = "block text-[12.5px] font-medium text-neutral-600 dark:text-neutral-300";
const hintClass = "mt-1 text-[12px] text-neutral-400";

/** Per-connection agent environment variables and optional POSIX `sh` init
 * command, plus an explicit warning against storing secrets in plain text. */
export function EnvVarsEditor({
  env,
  initCommand,
  onEnvChange,
  onInitCommandChange,
}: {
  env: SshEnvVar[];
  initCommand: string;
  onEnvChange: (env: SshEnvVar[]) => void;
  onInitCommandChange: (initCommand: string) => void;
}) {
  const { t } = useTranslation("graph");
  const initCommandId = useId();
  const initCommandHintId = useId();

  const updateRow = (index: number, patch: Partial<SshEnvVar>) => {
    onEnvChange(env.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const removeRow = (index: number) => {
    onEnvChange(env.filter((_, i) => i !== index));
  };

  const addRow = () => {
    if (env.length >= MAX_ENV_VARS) return;
    onEnvChange([...env, { key: "", value: "" }]);
  };

  return (
    <div className="flex flex-col gap-4 border-t border-black/5 pt-4 dark:border-white/5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className={labelClass}>{t("dialogs.openRemote.envVarsLabel")}</span>
          <button
            type="button"
            disabled={env.length >= MAX_ENV_VARS}
            onClick={addRow}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md border border-black/10 px-2 text-[12px] text-neutral-700 hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5",
              focusRing,
            )}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            {t("dialogs.openRemote.addEnvVar")}
          </button>
        </div>
        {env.length > 0 && (
          <div className="mt-2 flex flex-col gap-2">
            {env.map((row, index) => (
              <div key={index} className="flex items-center gap-1.5">
                <input
                  value={row.key}
                  aria-label={t("dialogs.openRemote.envKeyAriaLabel")}
                  placeholder={t("dialogs.openRemote.envKeyPlaceholder")}
                  onChange={(e) => updateRow(index, { key: e.target.value })}
                  className={cn(inputClass, "w-[40%] min-w-0")}
                />
                <input
                  value={row.value}
                  aria-label={t("dialogs.openRemote.envValueAriaLabel")}
                  placeholder={t("dialogs.openRemote.envValuePlaceholder")}
                  onChange={(e) => updateRow(index, { value: e.target.value })}
                  className={cn(inputClass, "min-w-0 flex-1")}
                />
                <button
                  type="button"
                  aria-label={t("dialogs.openRemote.envRemoveAriaLabel", { index: index + 1 })}
                  onClick={() => removeRow(index)}
                  className={cn(
                    "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-neutral-400 hover:bg-black/5 hover:text-neutral-700 dark:hover:bg-white/5 dark:hover:text-neutral-200",
                    focusRing,
                  )}
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className={hintClass}>{t("dialogs.openRemote.envVarsHint")}</div>
      </div>

      <div>
        <label htmlFor={initCommandId} className={labelClass}>
          {t("dialogs.openRemote.initCommandLabel")}
        </label>
        <textarea
          id={initCommandId}
          aria-describedby={initCommandHintId}
          rows={2}
          value={initCommand}
          onChange={(e) => onInitCommandChange(e.target.value)}
          placeholder={t("dialogs.openRemote.initCommandPlaceholder")}
          className={cn(
            "mt-1 w-full resize-y rounded-lg border border-black/10 bg-transparent px-3 py-2 font-mono text-[12.5px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] disabled:opacity-60 dark:border-white/10 dark:text-neutral-100",
            focusRing,
          )}
        />
        <div id={initCommandHintId} className={hintClass}>
          {t("dialogs.openRemote.initCommandHint")}
        </div>
      </div>

      <div
        role="note"
        className="flex gap-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2.5 text-[12px] leading-relaxed text-neutral-700 dark:text-neutral-200"
      >
        <WarningIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0">{t("dialogs.openRemote.nonSecretWarning")}</div>
      </div>
    </div>
  );
}
