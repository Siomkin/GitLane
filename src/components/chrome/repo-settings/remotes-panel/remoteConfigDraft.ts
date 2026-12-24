import type { RemoteInfo } from "@/lib/api";
import {
  effectiveRemoteInfo,
  FORGE_OVERRIDE_KEYS,
  giteaProbeRoot,
  validateWebUrlOverride,
  type ForgeOverrideKey,
  type WebUrlValidation,
} from "@/lib/remotes/remoteForge";
import { validateRemoteUrl, type RemoteValidity } from "@/lib/remotes/remotes";
import type { RemoteConfigUpdate } from "@/store/repo";

export interface RemoteConfigDraft {
  url: string;
  forge: string;
  webUrl: string;
}

export interface EvaluatedRemoteConfigDraft {
  validity: RemoteValidity;
  webValidation: WebUrlValidation;
  probeTarget: string | null;
  inferredWebRoot: string | null;
  hasChanges: boolean;
  canSave: boolean;
  /** Saving also overwrites the remote's separate push URL. */
  replacesPushUrl: boolean;
  payload: RemoteConfigUpdate;
}

export function isForgeOverrideKey(value: string | null | undefined): value is ForgeOverrideKey {
  return Boolean(value && (FORGE_OVERRIDE_KEYS as readonly string[]).includes(value));
}

export function evaluateRemoteConfigDraft(
  remote: RemoteInfo,
  draft: RemoteConfigDraft,
): EvaluatedRemoteConfigDraft {
  const trimmedUrl = draft.url.trim();
  const validity = validateRemoteUrl(draft.url);
  const webValidation = validateWebUrlOverride(draft.webUrl);

  const nextForge = draft.forge || null;
  const nextWebUrl = webValidation.ok ? webValidation.normalized : null;
  const draftEffective = effectiveRemoteInfo({
    fetchUrl: trimmedUrl,
    pushUrl: trimmedUrl,
    forgeOverride: nextForge,
    webUrlOverride: nextWebUrl,
  });

  // Derive the candidate Gitea/Forgejo probe root (including any reverse-proxy
  // subpath) independently of the current forge classification so Detect works
  // out of the box on unclassified subpath URLs like `https://host/git/o/r.git`.
  const probeTarget = nextWebUrl ?? giteaProbeRoot(trimmedUrl) ?? draftEffective.webRoot;
  const urlChanged = trimmedUrl !== remote.fetchUrl;
  const forgeConfigChanged =
    nextForge !== (remote.forgeOverride ?? null) || nextWebUrl !== (remote.webUrlOverride ?? null);
  const hasChanges = urlChanged || forgeConfigChanged;

  return {
    validity,
    webValidation,
    probeTarget,
    inferredWebRoot: draftEffective.webRoot,
    hasChanges,
    // An unedited URL is not written, so a redacted one must not block forge edits.
    canSave: (validity.ok || !urlChanged) && webValidation.ok && hasChanges,
    replacesPushUrl: urlChanged && remote.pushUrl !== "" && remote.pushUrl !== remote.fetchUrl,
    payload: {
      url: urlChanged ? trimmedUrl : null,
      forgeConfigChanged,
      forgeOverride: nextForge,
      webUrlOverride: nextWebUrl,
    },
  };
}
