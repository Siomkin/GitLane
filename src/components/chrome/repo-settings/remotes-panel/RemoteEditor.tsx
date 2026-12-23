import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ForgeProbeResult, RemoteInfo } from "@/lib/api";
import { WarningIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { RemoteConfigUpdate } from "@/store/repo";
import { RemoteForgeConfigFields } from "./RemoteForgeConfigFields";
import { RemoteProtocolSwitch } from "./RemoteProtocolSwitch";
import { RemoteUrlField } from "./RemoteUrlField";
import { RemoteValidityLine } from "./RemoteValidityLine";
import { evaluateRemoteConfigDraft } from "./remoteConfigDraft";
import { useForgeDetection } from "./useForgeDetection";

/** Inline editor for one remote's URL and forge/Web URL overrides.
 * Mounted only while editing so its draft state and probe lifetime stay bounded. */
export const RemoteEditor = ({
  remote,
  busy,
  onProbeForge,
  onSave,
  onCancel,
}: {
  remote: RemoteInfo;
  busy: boolean;
  onProbeForge: (webUrl: string) => Promise<ForgeProbeResult>;
  onSave: (name: string, payload: RemoteConfigUpdate) => Promise<boolean>;
  onCancel: () => void;
}) => {
  const { t } = useTranslation(["settings", "common"]);
  const [url, setUrl] = useState(remote.fetchUrl);
  const [forge, setForge] = useState(remote.forgeOverride ?? "");
  const [webUrl, setWebUrl] = useState(remote.webUrlOverride ?? "");

  const handleDetected = useCallback((kind: string) => setForge(kind), []);
  const { probeState, detect, invalidateProbe } = useForgeDetection(onProbeForge, handleDetected);

  const changeUrl = (value: string) => {
    setUrl(value);
    invalidateProbe();
  };

  const evaluated = evaluateRemoteConfigDraft(remote, { url, forge, webUrl });
  const webUrlError = evaluated.webValidation.ok
    ? null
    : t(`settings:repoSettings.remotes.forgeConfig.webUrlErrors.${evaluated.webValidation.errorKey}`);

  return (
    <div className="mt-3">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
        {t("settings:repoSettings.remotes.remoteUrlLabel")}
      </span>
      <RemoteProtocolSwitch
        url={url}
        onChange={changeUrl}
        webRoot={evaluated.inferredWebRoot}
        forgeOverride={forge}
      >
        <RemoteUrlField
          value={url}
          onChange={changeUrl}
          invalid={evaluated.validity.level === "bad"}
          autoFocus
          ariaLabel={t("settings:repoSettings.remotes.urlForAria", { name: remote.name })}
        />
      </RemoteProtocolSwitch>
      {evaluated.replacesPushUrl && (
        <p role="status" className="mt-2 flex items-start gap-1.5 text-[12.5px] text-amber-600 dark:text-amber-400">
          <WarningIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">
            {t("settings:repoSettings.remotes.replacesPushUrl", { url: remote.pushUrl })}
          </span>
        </p>
      )}
      <RemoteForgeConfigFields
        remoteName={remote.name}
        forgeValue={forge}
        webUrlValue={webUrl}
        webUrlPlaceholder={
          evaluated.inferredWebRoot ?? t("settings:repoSettings.remotes.forgeConfig.webUrlPlaceholder")
        }
        webUrlError={webUrlError}
        canProbe={Boolean(evaluated.probeTarget && evaluated.webValidation.ok)}
        busy={busy}
        probeState={probeState}
        onForgeChange={(value) => {
          setForge(value);
          invalidateProbe();
        }}
        onWebUrlChange={(value) => {
          setWebUrl(value);
          invalidateProbe();
        }}
        onDetect={() => void detect(evaluated.probeTarget)}
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <RemoteValidityLine validity={evaluated.validity} />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              invalidateProbe();
              onCancel();
            }}
            className="h-9 rounded-lg border border-black/10 px-3.5 text-[13px] font-semibold text-neutral-600 hover:bg-black/[0.04] dark:border-white/[0.14] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
          >
            {t("common:actions.cancel")}
          </button>
          <button
            type="button"
            disabled={!evaluated.canSave || busy}
            onClick={async () => {
              invalidateProbe();
              const ok = await onSave(remote.name, evaluated.payload);
              if (ok) onCancel();
            }}
            className={cn(
              "h-9 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40",
              focusRing,
            )}
          >
            {t("common:actions.save")}
          </button>
        </div>
      </div>
    </div>
  );
};
