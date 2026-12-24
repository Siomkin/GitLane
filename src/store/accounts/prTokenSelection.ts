// Pure PR keychain-token resolution shared by `transportAuth.ts`.
// Mirrors Rust `validate_repository_authority` so an SSH remote without a Web
// URL override falls back to a same-host ported token only when candidates
// share a single API authority (or an explicit saved choice selects one).

import { authoritiesMatch } from "@/lib/remotes/remoteForge";
import type { ResolvedPrRemoteHosts } from "@/store/accounts/prRemoteHosts";
import {
  pickProviderTokenForHost,
  providerTokenKey,
  selectBestProviderToken,
  type StoredProviderToken,
} from "@/store/accountsStorage";

export type PrTokenProvider = "gitlab" | "bitbucket" | "gitea" | "forgejo";

export function selectPrProviderToken(
  tokens: Record<string, StoredProviderToken>,
  hosts: ResolvedPrRemoteHosts,
  provider: PrTokenProvider,
  chosenKey?: string,
): StoredProviderToken | undefined {
  const named = hosts.user ? tokens[providerTokenKey(hosts.credentialHost, hosts.user)] : undefined;
  if (named?.provider === provider) return named;

  if (hosts.allowPortFallback && chosenKey) {
    const chosenToken = tokens[chosenKey];
    if (
      chosenToken?.provider === provider &&
      authoritiesMatch(chosenToken.credentialHost, hosts.credentialHost)
    ) {
      return chosenToken;
    }
  }

  const exact = pickProviderTokenForHost(tokens, hosts.credentialHost, provider, chosenKey);
  if (exact || !hosts.allowPortFallback) return exact;

  const candidates = Object.values(tokens).filter(
    (t) => t.provider === provider && authoritiesMatch(t.credentialHost, hosts.credentialHost),
  );
  const distinctAuthorities = new Set(candidates.map((t) => t.credentialHost.trim().toLowerCase()));
  if (distinctAuthorities.size !== 1) return undefined;
  return selectBestProviderToken(candidates);
}
