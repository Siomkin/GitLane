import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { FORGE_NAMES } from "@/lib/remotes/forgeHelp";
import { FORGE_OVERRIDE_KEYS } from "@/lib/remotes/remoteForge";
import { focusRing } from "@/lib/ui";
import { Spinner } from "@/components/ui/Loading";
import { Select } from "@/components/ui/Select";
import type { ForgeProbeState } from "./useForgeDetection";

export interface RemoteForgeConfigFieldsProps {
  remoteName: string;
  forgeValue: string;
  webUrlValue: string;
  webUrlPlaceholder: string;
  webUrlError: string | null;
  canProbe: boolean;
  busy: boolean;
  probeState: ForgeProbeState;
  onForgeChange: (value: string) => void;
  onWebUrlChange: (value: string) => void;
  onDetect: () => void;
}

/** Per-remote Forge Type override, on-demand server probe, and optional HTTP(S)
 * Web & API Base URL fields inside the Remotes inline editor. */
export function RemoteForgeConfigFields({
  remoteName,
  forgeValue,
  webUrlValue,
  webUrlPlaceholder,
  webUrlError,
  canProbe,
  busy,
  probeState,
  onForgeChange,
  onWebUrlChange,
  onDetect,
}: RemoteForgeConfigFieldsProps) {
  const { t } = useTranslation("settings");
  const probing = probeState.status === "probing";

  return (
    <div className="mt-3 grid gap-3 border-t border-black/[0.06] pt-3 dark:border-white/[0.08] sm:grid-cols-2">
      <div>
        <label
          htmlFor={`remote-forge-${remoteName}`}
          className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500"
        >
          {t("repoSettings.remotes.forgeConfig.forgeTypeLabel")}
        </label>
        <div className="flex items-center gap-2">
          <Select
            id={`remote-forge-${remoteName}`}
            aria-label={t("repoSettings.remotes.forgeConfig.forgeTypeAria", { name: remoteName })}
            value={forgeValue}
            disabled={busy}
            onChange={(e) => onForgeChange(e.target.value)}
            wrapperClassName="min-w-0 flex-1"
            className={cn(
              "h-9 w-full rounded-lg border border-black/10 bg-white pl-2.5 text-[13px] font-medium text-neutral-800 dark:border-white/[0.14] dark:bg-neutral-800 dark:text-neutral-100",
              focusRing,
            )}
          >
            <option value="" className="dark:bg-neutral-800">
              {t("repoSettings.remotes.forgeConfig.autoDetect")}
            </option>
            {FORGE_OVERRIDE_KEYS.map((key) => (
              <option key={key} value={key} className="dark:bg-neutral-800">
                {FORGE_NAMES[key].label}
              </option>
            ))}
          </Select>
          <button
            type="button"
            disabled={busy || !canProbe || probing}
            onClick={onDetect}
            title={t("repoSettings.remotes.forgeConfig.detectTitle")}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-black/10 px-3 text-[12.5px] font-semibold text-neutral-700 hover:bg-black/[0.04] disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.14] dark:text-neutral-200 dark:hover:bg-white/[0.06]",
              focusRing,
            )}
          >
            {probing && <Spinner className="h-3.5 w-3.5" />}
            {t("repoSettings.remotes.forgeConfig.detectButton")}
          </button>
        </div>

        {probeState.status === "probing" && (
          <p className="mt-1.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
            {t("repoSettings.remotes.forgeConfig.probing")}
          </p>
        )}
        {probeState.status === "detected" && (
          <p className="mt-1.5 text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
            {probeState.version
              ? t("repoSettings.remotes.forgeConfig.detected", {
                  forge: FORGE_NAMES[probeState.kind].label,
                  version: probeState.version,
                })
              : t("repoSettings.remotes.forgeConfig.detectedNoVersion", {
                  forge: FORGE_NAMES[probeState.kind].label,
                })}
          </p>
        )}
        {probeState.status === "notFound" && (
          <p className="mt-1.5 text-[11.5px] text-amber-600 dark:text-amber-400">
            {t("repoSettings.remotes.forgeConfig.notFound")}
          </p>
        )}
        {probeState.status === "error" && (
          <p className="mt-1.5 text-[11.5px] text-rose-600 dark:text-rose-400">
            {t("repoSettings.remotes.forgeConfig.probeError", { error: probeState.message })}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor={`remote-web-url-${remoteName}`}
          className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500"
        >
          {t("repoSettings.remotes.forgeConfig.webUrlLabel")}
        </label>
        <input
          id={`remote-web-url-${remoteName}`}
          type="text"
          value={webUrlValue}
          disabled={busy}
          spellCheck={false}
          autoComplete="off"
          placeholder={webUrlPlaceholder}
          aria-label={t("repoSettings.remotes.forgeConfig.webUrlAria", { name: remoteName })}
          aria-invalid={webUrlError !== null}
          onChange={(e) => onWebUrlChange(e.target.value)}
          className={cn(
            "h-9 w-full rounded-lg border bg-white px-2.5 font-mono text-[12.5px] text-neutral-800 placeholder:text-neutral-400 dark:bg-neutral-800 dark:text-neutral-100 dark:placeholder:text-neutral-500",
            webUrlError
              ? "border-rose-500/60 focus-visible:ring-rose-500/40"
              : "border-black/10 dark:border-white/[0.14]",
            focusRing,
          )}
        />
        {webUrlError ? (
          <p className="mt-1.5 text-[11.5px] text-rose-600 dark:text-rose-400">{webUrlError}</p>
        ) : (
          <p className="mt-1.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
            {t("repoSettings.remotes.forgeConfig.webUrlHint")}
          </p>
        )}
      </div>
    </div>
  );
}
