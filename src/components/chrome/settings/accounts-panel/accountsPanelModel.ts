// Pure derivation of the Accounts page's provider sections: which connections
// belong to which provider, and what each provider can do. No React/IPC here.

import type { ForgeAuthStatus, RemoteInfo } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { supportsPullRequests, supportsPullRequestsViaForgeAuth } from "@/lib/remotes/forgeHelp";
import { remoteProviderFromOverride } from "@/lib/remotes/remoteForge";
import { credentialScopePath, detectRemoteUrl, forgeAuthProviderFor, type RemoteProvider } from "@/lib/remotes/remotes";
import type { Account, StoredProviderToken } from "@/store/accounts";
import type { Capability } from "./ProviderSection";
import { VISIBLE_PROVIDER_KEYS, type ProviderKey } from "./providers";
import type { TransportCredentialAccount } from "./TransportCredentialCard";

function providerKeyForRemote(provider: RemoteProvider): ProviderKey | null {
  const key = provider === "github" ? "github" : forgeAuthProviderFor(provider);
  return key && VISIBLE_PROVIDER_KEYS.includes(key) ? key : null;
}

/** The HTTPS usernames in the repo's remote URLs, one per stored helper entry. */
function repoTransportCredentials(remotes: RemoteInfo[]): TransportCredentialAccount[] {
  const seen = new Set<string>();
  const credentials: TransportCredentialAccount[] = [];
  for (const remote of remotes) {
    const info = detectRemoteUrl(remote.pushUrl || remote.fetchUrl);
    const effectiveProvider = remoteProviderFromOverride(remote.forgeOverride) ?? info.provider;
    const provider = providerKeyForRemote(effectiveProvider);
    if (!provider || !info.user || !info.credentialHost) continue;
    const credentialPath = credentialScopePath({ ...info, provider: effectiveProvider });
    // Azure helper entries are path-scoped, so two repos on dev.azure.com with
    // the same username remain independently updateable/forgettable.
    const key = `${provider}\u0000${info.credentialHost}\u0000${credentialPath ?? ""}\u0000${info.user}`;
    if (seen.has(key)) continue;
    seen.add(key);
    credentials.push({
      provider,
      credentialHost: info.credentialHost,
      credentialPath,
      login: info.user,
      remoteName: remote.name,
    });
  }
  return credentials;
}

export function buildProviderSections({
  accounts,
  forgeAuth,
  tokens: allTokens,
  remotes,
}: {
  accounts: Account[];
  forgeAuth: ForgeAuthStatus[];
  tokens: StoredProviderToken[];
  remotes: RemoteInfo[];
}) {
  const connectedForges = forgeAuth.filter((f) => f.authenticated === true);
  const transportCredentials = repoTransportCredentials(remotes);

  // Group every connection under its provider so a row's provider is obvious from
  // the section header (GL-141), and only surface the providers in the picker —
  // a stray CLI sign-in on another forge is simply not shown here.
  return VISIBLE_PROVIDER_KEYS.map((provider) => {
    const ghAccounts = provider === "github" ? accounts : [];
    const forges = provider === "github" ? [] : connectedForges.filter((f) => f.provider === provider);
    const tokens = allTokens.filter((t) => t.provider === provider);
    const helpers = transportCredentials.filter((credential) => {
      if (credential.provider !== provider) return false;
      const login = credential.login.toLowerCase();
      if (
        provider === "github" &&
        ghAccounts.some(
          (account) =>
            account.login.toLowerCase() === login &&
            (credential.credentialHost === account.host.toLowerCase() ||
              credential.credentialHost.endsWith(`.${account.host.toLowerCase()}`)),
        )
      ) {
        return false;
      }
      if (
        forges.some(
          (status) => status.account?.username.toLowerCase() === login && status.authenticated === true,
        )
      ) {
        return false;
      }
      return !tokens.some(
        (token) =>
          token.credentialHost.toLowerCase() === credential.credentialHost &&
          (token.transportUsername ?? token.login).toLowerCase() === login,
      );
    });
    if (ghAccounts.length + forges.length + tokens.length + helpers.length === 0) return null;

    // Section-level capability, derived from the members (no repo scope): gh does
    // PRs, as does a GitHub keychain token; GitLab does MRs once glab is signed in or a token is stored; Bitbucket
    // does PRs only with a stored keychain token, else it is transport-only.
    let capability: Capability = null;
    if (provider === "github") {
      // A keychain token serves PRs too: gh runs with it instead of a gh login.
      capability = ghAccounts.some((a) => a.healthy) || tokens.length > 0
        ? { label: i18n.t("settings:accounts.capabilities.pullRequests"), tone: "pr" }
        : helpers.length > 0
          ? { label: i18n.t("settings:accounts.capabilities.transportOnly"), tone: "muted" }
        : { label: i18n.t("settings:accounts.capabilities.needsReauth"), tone: "warn" };
    } else if (supportsPullRequests(provider)) {
      const prReady = (supportsPullRequestsViaForgeAuth(provider) && forges.length > 0) || tokens.length > 0;
      capability = prReady
        ? {
            label: i18n.t(
              provider === "gitlab"
                ? "settings:accounts.capabilities.mergeRequests"
                : "settings:accounts.capabilities.pullRequests",
            ),
            tone: "pr",
          }
        : helpers.length > 0
          ? { label: i18n.t("settings:accounts.capabilities.transportOnly"), tone: "muted" }
          : { label: i18n.t("settings:accounts.capabilities.signInOnly"), tone: "muted" };
    } else {
      capability = { label: i18n.t("settings:accounts.capabilities.transportOnly"), tone: "muted" };
    }

    return { provider, capability, ghAccounts, forges, tokens, helpers };
  }).filter((s): s is NonNullable<typeof s> => s !== null);
}
