import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { SshEnvVar } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { CloseIcon, PlusIcon, WarningIcon } from "@/components/ui/icons";
import { envRowProblems, MAX_ENV_VARS } from "./model";

const inputClass = cn(
  "h-9 rounded-lg border border-black/10 bg-black/[0.03] px-2.5 font-mono text-[12.5px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100",
  focusRing,
);
const invalidInputClass = "border-rose-500/70 bg-rose-500/[0.06] focus:border-rose-500 dark:border-rose-500/60 dark:bg-rose-500/[0.08]";
const labelClass = "block text-[12.5px] font-medium text-neutral-700 dark:text-neutral-200";
const hintClass = "mt-1.5 text-[11.5px] leading-relaxed text-neutral-500 dark:text-neutral-400";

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
  const rowProblems = envRowProblems(env);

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
    <div className="flex flex-col gap-4 border-t border-black/[0.06] pt-4 dark:border-white/[0.06]">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className={labelClass}>{t("dialogs.openRemote.envVarsLabel")}</span>
          <button
            type="button"
            disabled={env.length >= MAX_ENV_VARS}
            onClick={addRow}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-md border border-black/10 bg-black/[0.02] px-2.5 text-[12px] font-medium text-neutral-700 hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-200 dark:hover:bg-white/[0.07]",
              focusRing,
            )}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            {t("dialogs.openRemote.addEnvVar")}
          </button>
        </div>

        {env.length > 0 && (
          <div className="mt-2.5 flex flex-col gap-2">
            <div className="grid grid-cols-[minmax(0,38%)_minmax(0,1fr)_28px] items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.07em] text-neutral-400 dark:text-neutral-500">
              <span>{t("dialogs.openRemote.envKeyColumn")}</span>
              <span>{t("dialogs.openRemote.envValueColumn")}</span>
              <span />
            </div>
            {env.map((row, index) => {
              const problem = rowProblems[index] ?? null;
              return (
                <div key={index}>
                  <div className="grid grid-cols-[minmax(0,38%)_minmax(0,1fr)_28px] items-center gap-2">
                    <input
                      value={row.key}
                      aria-label={t("dialogs.openRemote.envKeyAriaLabel")}
                      aria-invalid={problem?.field === "key" || undefined}
                      placeholder={t("dialogs.openRemote.envKeyPlaceholder")}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      autoComplete="off"
                      onChange={(e) => updateRow(index, { key: e.target.value })}
                      className={cn(inputClass, "min-w-0", problem?.field === "key" && invalidInputClass)}
                    />
                    <input
                      value={row.value}
                      aria-label={t("dialogs.openRemote.envValueAriaLabel")}
                      aria-invalid={problem?.field === "value" || undefined}
                      placeholder={t("dialogs.openRemote.envValuePlaceholder")}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      autoComplete="off"
                      onChange={(e) => updateRow(index, { value: e.target.value })}
                      className={cn(inputClass, "min-w-0", problem?.field === "value" && invalidInputClass)}
                    />
                    <button
                      type="button"
                      aria-label={t("dialogs.openRemote.envRemoveAriaLabel", { index: index + 1 })}
                      onClick={() => removeRow(index)}
                      className={cn(
                        "grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-400 hover:bg-black/5 hover:text-neutral-700 dark:hover:bg-white/5 dark:hover:text-neutral-200",
                        focusRing,
                      )}
                    >
                      <CloseIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {problem && (
                    <div role="alert" className="mt-1 text-[11.5px] text-rose-500">
                      {problem.message}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div className={hintClass}>{t("dialogs.openRemote.envVarsHint")}</div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={initCommandId} className={labelClass}>
            {t("dialogs.openRemote.initCommandLabel")}
          </label>
          <span className="font-mono text-[11px] text-neutral-400 dark:text-neutral-500">POSIX sh</span>
        </div>
        <textarea
          id={initCommandId}
          aria-describedby={initCommandHintId}
          rows={2}
          value={initCommand}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          autoComplete="off"
          onChange={(e) => onInitCommandChange(e.target.value)}
          placeholder={t("dialogs.openRemote.initCommandPlaceholder")}
          className={cn(
            "mt-1.5 w-full resize-y rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2 font-mono text-[12.5px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100",
            focusRing,
          )}
        />
        <div id={initCommandHintId} className={hintClass}>
          {t("dialogs.openRemote.initCommandHint")}
        </div>
      </div>

      <div
        role="note"
        className="flex gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2.5 text-[12px] leading-relaxed text-neutral-700 dark:bg-amber-500/[0.10] dark:text-neutral-200"
      >
        <WarningIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0">
          <div className="font-semibold text-amber-900 dark:text-amber-200">
            {t("dialogs.openRemote.nonSecretWarningTitle")}
          </div>
          <div className="mt-0.5 text-neutral-600 dark:text-neutral-300">
            {t("dialogs.openRemote.nonSecretWarning")}
          </div>
        </div>
      </div>
    </div>
  );
}
