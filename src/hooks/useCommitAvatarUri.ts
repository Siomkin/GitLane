import { useEffect, useSyncExternalStore } from "react";
import {
  isDiceBearStyle,
  normalizeAvatarIdentityKey,
  resolveAvatarSeed,
  type CommitAvatarStyle,
} from "@/lib/commitAvatars";
import {
  diceBearAvatarDataUri,
  ensureDiceBearStyleLoaded,
  getDiceBearStylesRevision,
  subscribeDiceBearStyles,
} from "@/lib/dicebearAvatar";
import { useUi } from "@/store/ui";

export interface UseCommitAvatarUriOptions {
  /** Skip loading and return `null` when false (e.g. for known AI agents). */
  enabled?: boolean;
  /** Override the stored `commitAvatarStyle` (e.g. for settings previews). */
  style?: CommitAvatarStyle;
  /** Override the per-identity seed when previewing an unsaved draft. */
  overrideSeed?: string | null;
}

/** Return the local deterministic `data:image/svg+xml` URI for a commit author
 * under the active procedural avatar style, or `null` when Initials is active,
 * disabled, or the lazy style chunk is still loading. */
export function useCommitAvatarUri(
  email: string | null | undefined,
  name?: string | null,
  options?: UseCommitAvatarUriOptions,
): string | null {
  const enabled = options?.enabled ?? true;
  const storedStyle = useUi((state) => state.commitAvatarStyle);
  const globalSeed = useUi((state) => state.commitAvatarSeed);
  const identitySeeds = useUi((state) => state.identityAvatarSeeds);
  const style = options?.style ?? storedStyle;
  const procedural = enabled && isDiceBearStyle(style) ? style : null;

  // Subscribe to style chunk readiness so DOM surfaces re-render once loaded.
  useSyncExternalStore(
    subscribeDiceBearStyles,
    getDiceBearStylesRevision,
    getDiceBearStylesRevision,
  );

  useEffect(() => {
    if (!procedural) return;
    void ensureDiceBearStyleLoaded(procedural).catch(() => {});
  }, [procedural]);

  if (!procedural) return null;

  let seed: string;
  if (options?.overrideSeed !== undefined) {
    const idKey = normalizeAvatarIdentityKey(email, name);
    const custom = options.overrideSeed?.trim() || globalSeed.trim();
    seed = custom ? `${idKey}#${custom}` : idKey;
  } else {
    seed = resolveAvatarSeed(email, name, globalSeed, identitySeeds);
  }

  return diceBearAvatarDataUri(procedural, seed);
}
