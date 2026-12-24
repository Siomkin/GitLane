// Match the backend-resolved PR forge (`RepoForge`) back to its owning remote
// in default-first, fetch-before-push order (mirroring Rust's `remote_entries`)
// so PR credential selection and per-remote token preferences always agree with
// the authority Rust validates.

import { ForgeKind, type RemoteInfo } from "@/lib/api";
import { isRemoteLocator } from "@/lib/paths";
import { defaultRemote } from "@/lib/remotes/remoteAccounts";
import {
  authoritiesMatch,
  effectiveRemoteInfo,
  splitAuthority,
  validateWebUrlOverride,
  type EffectiveRemoteInfo,
} from "@/lib/remotes/remoteForge";
import { storeLinks } from "@/store/links";

export interface ResolvedPrRemoteHosts {
  host: string;
  credentialHost: string;
  user: string | null;
  remote: string | null;
  webRoot: string | null;
  /** True when the matched remote's explicit Web URL override uses plain HTTP
   * or a reverse-proxy subpath that CLI transports (e.g. `glab`) cannot target. */
  requiresRestApi: boolean;
  /** True for an SSH remote with no explicit Web URL override, where Rust
   * `validate_repository_authority` allows binding a same-host ported token. */
  allowPortFallback: boolean;
}

function providerKeyForForgeKind(kind: string): string {
  return kind === ForgeKind.AzureDevOps ? "azure" : kind;
}

function webUrlRequiresRestTransport(webUrlOverride: string | null | undefined): boolean {
  const checked = validateWebUrlOverride(webUrlOverride ?? "");
  if (!checked.ok || !checked.normalized) return false;
  try {
    const parsed = new URL(checked.normalized);
    return parsed.protocol !== "https:" || parsed.pathname.replace(/\/+$/, "") !== "";
  } catch {
    return false;
  }
}

function matchRemoteForProvider(
  remotes: RemoteInfo[],
  targetProvider: string,
  backendAuthority: string | null,
): { remote: RemoteInfo | null; info: EffectiveRemoteInfo | null } {
  const def = defaultRemote(remotes);
  const ordered = def ? [def, ...remotes.filter((r) => r.name !== def.name)] : remotes;

  let matchedRemote: RemoteInfo | null = null;
  let matchedInfo: EffectiveRemoteInfo | null = null;
  let fallbackRemote: RemoteInfo | null = null;
  let fallbackInfo: EffectiveRemoteInfo | null = null;

  for (const r of ordered) {
    const urls =
      r.pushUrl && r.pushUrl !== r.fetchUrl
        ? [r.fetchUrl, r.pushUrl].filter(Boolean)
        : [r.fetchUrl].filter(Boolean);
    for (const url of urls) {
      const info = effectiveRemoteInfo({
        fetchUrl: url,
        pushUrl: url,
        forgeOverride: r.forgeOverride,
        webUrlOverride: r.webUrlOverride,
      });
      if (info.provider !== targetProvider) continue;
      const entryAuthority = info.displayHost ?? info.credentialHost ?? info.host;
      if (
        !backendAuthority ||
        (entryAuthority && entryAuthority.toLowerCase() === backendAuthority.toLowerCase())
      ) {
        matchedRemote = r;
        matchedInfo = info;
        break;
      }
      if (
        !fallbackRemote &&
        entryAuthority &&
        authoritiesMatch(entryAuthority, backendAuthority)
      ) {
        fallbackRemote = r;
        fallbackInfo = info;
      }
    }
    if (matchedRemote) break;
  }

  return {
    remote: matchedRemote ?? fallbackRemote,
    info: matchedInfo ?? fallbackInfo,
  };
}

/** Host + credential authority for the open repo's backend-resolved `kind`
 * forge, else null. Uses the backend-resolved authority (`forge.host`) as
 * authoritative and matches the owning remote before applying preferences. */
export function remoteHostsFor(kind: ForgeKind): ResolvedPrRemoteHosts | null {
  const { forge, remotes = [] } = storeLinks.openRepo();
  if (!forge || forge.kind !== kind) return null;

  const backendAuthority = forge.host?.trim() || null;
  const { remote: resolvedRemote, info: resolvedInfo } = matchRemoteForProvider(
    remotes,
    providerKeyForForgeKind(kind),
    backendAuthority,
  );
  const credentialHost =
    backendAuthority ??
    resolvedInfo?.displayHost ??
    resolvedInfo?.credentialHost ??
    resolvedInfo?.host ??
    null;
  const host =
    (backendAuthority ? splitAuthority(backendAuthority).hostname : null) ??
    resolvedInfo?.host ??
    null;
  return host && credentialHost
    ? {
        host,
        credentialHost,
        user: resolvedInfo?.user ?? null,
        remote: resolvedRemote?.name ?? null,
        webRoot: resolvedInfo?.webRoot ?? null,
        requiresRestApi: webUrlRequiresRestTransport(resolvedRemote?.webUrlOverride),
        allowPortFallback:
          splitAuthority(credentialHost).port === null &&
          Boolean(resolvedInfo?.ssh) &&
          !resolvedRemote?.webUrlOverride,
      }
    : null;
}

/** Default onboarding host/authority + web root for `provider` in the open
 * local repository, reusing the same default-first, fetch-before-push,
 * backend-authority-aligned resolution as PR authentication. */
export function resolveOpenProviderHost(
  provider: string,
): { host: string; credentialHost: string; webRoot: string | null; user: string | null } | undefined {
  const { summary, forge, remotes = [] } = storeLinks.openRepo();
  if (!summary || isRemoteLocator(summary.path)) return undefined;
  const targetProvider = providerKeyForForgeKind(provider);
  const backendAuthority =
    forge && providerKeyForForgeKind(forge.kind ?? "") === targetProvider
      ? forge.host?.trim() || null
      : null;
  const { info } = matchRemoteForProvider(remotes, targetProvider, backendAuthority);
  const credentialHost =
    backendAuthority ?? info?.displayHost ?? info?.credentialHost ?? info?.host ?? null;
  if (!credentialHost) return undefined;
  const host =
    (backendAuthority ? splitAuthority(backendAuthority).hostname : null) ??
    info?.host ??
    credentialHost;
  return { host, credentialHost, webRoot: info?.webRoot ?? null, user: info?.user ?? null };
}
