// How an account is *resolved* for a git operation or the PR surface — pure
// reads over the account list, the keychain-token metadata and the forge-auth
// probe. Nothing here writes: every function answers "which credential
// authenticates this remote / this repo's PRs", git-natively (the HTTPS URL
// username is the account selector) and without ever carrying token material.

import {
  ForgeKind,
  type ForgeAuthStatus,
  type GitTransportAuthRef,
  type GitTransportProvider,
  type GithubAccountRef,
  type GitlabGlabAuthRef,
} from "@/lib/api";
import { isRemoteLocator } from "@/lib/paths";
import { remoteProviderFromOverride } from "@/lib/remotes/remoteForge";
import {
  detectRemoteUrl,
  forgeAuthProviderFor,
  transportProviderForForgeAuth,
  transportProviderForRemoteProvider,
} from "@/lib/remotes/remotes";
import { accountMatchesRemoteHost } from "@/store/accountBindings";
import type { Account } from "@/store/accounts/ghAccounts";
import { remoteHostsFor } from "@/store/accounts/prRemoteHosts";
import { selectPrProviderToken, type PrTokenProvider } from "@/store/accounts/prTokenSelection";
import { captureRepoMutationTarget } from "@/store/accounts/repoMutation";
import {
  pickProviderTokenForHost,
  providerTokenKey,
  readForgeCredentials,
  readRemoteTokenChoice,
  TOKEN_ACCOUNT_PREFIX,
  type StoredProviderToken,
} from "@/store/accountsStorage";
import { storeLinks } from "@/store/links";

export type GitTransportDirection = "fetch" | "push";

/** The HTTPS URL username that selects a per-remote account choice: an account
 * id, a `TOKEN_ACCOUNT_PREFIX` keychain token, or null for none. A token whose
 * login a gh account shares can't be named in the URL (gh would match first),
 * but a URL with no username resolves to it. */
export function remoteUsernameForChoice(
  id: string | null,
  accounts: Account[],
  tokens: Record<string, StoredProviderToken>,
  info: { host: string | null; credentialHost: string | null },
): string | null {
  const account = accounts.find((a) => a.id === id);
  if (account) return account.login;
  const token = id?.startsWith(TOKEN_ACCOUNT_PREFIX) ? tokens[id.slice(TOKEN_ACCOUNT_PREFIX.length)] : undefined;
  if (!token) return null;
  const user = token.transportUsername ?? token.login;
  const clashes = accounts.some(
    (a) => accountMatchesRemoteHost(a, info) && a.login.toLowerCase() === user.toLowerCase(),
  );
  return clashes ? null : user;
}

export interface PrAuthStatus {
  ready: boolean;
  label: string | null;
  /** True when the provider's PR auth relies on an async CLI probe (`glab` / `origin`). */
  awaitsForgeAuth: boolean;
}

export interface TransportAuthSlice {
  /** The keychain token `remote` chose in the open repo, as a `providerTokenKey`. */
  remoteTokenChoice: (remote: string) => string | undefined;
  /** Provider-aware PR/MR auth readiness + display label for the active forge. */
  prAuthFor: (provider: string | null | undefined) => PrAuthStatus;
  /** Non-secret account ref the PR surface passes for the open local repo, or
   * null for SSH remotes (server login) or zero-config CLI sessions. */
  prAccountRef: () => GithubAccountRef | null;
  /** Provider-neutral git transport auth for the URL `remote` uses in
   * `direction`, or null for system git credentials / SSH without inline helper
   * injection. Push is the default for existing push-family callers. */
  transportAuthForRemote: (
    remote: string,
    direction?: GitTransportDirection,
  ) => GitTransportAuthRef | null;
  /** The `gitlabGlab` transport ref for a GitLab host, or null when glab can't
   * serve it (not GitLab, glab not installed/authed, or an HTTPS credential is
   * saved for GitLab). Shared by `transportAuthForRemote` and the clone flow so
   * both wire glab identically (GL-139). */
  gitlabGlabAuth: (
    host: string,
    credentialHost: string,
    provider: GitTransportProvider,
  ) => GitlabGlabAuthRef | null;
}

/** What resolution reads from the rest of the store. */
type TransportAuthHost = TransportAuthSlice & {
  accounts: Account[];
  forgeAuth: ForgeAuthStatus[];
  providerTokens: Record<string, StoredProviderToken>;
  repoAccountRef: GithubAccountRef | null;
  repoBindingKey: string | null;
  repoRemoteAccountIds: Record<string, string | null>;
};

/** Whether glab can authenticate GitLab transport: installed and signed in, and
 * not shadowed by a saved GitLab HTTPS credential (that lives in the user's own
 * helper, and glab's reset would shadow it). The one gate both
 * `gitlabGlabAuth` and the clone form's "Signed in via glab" line read. */
export function glabUsableFor(forgeAuth: ForgeAuthStatus[]): boolean {
  return (
    readForgeCredentials()["gitlab"] === undefined &&
    forgeAuth.some(
      (f) => f.provider === "gitlab" && f.cli === "glab" && f.available === true && f.authenticated === true,
    )
  );
}

export function createTransportAuthSlice(get: () => TransportAuthHost): TransportAuthSlice {
  const remoteTokenChoice = (remote: string) => {
    const repoKey = captureRepoMutationTarget(get().repoBindingKey).bindingKey;
    return repoKey ? readRemoteTokenChoice(repoKey, remote) : undefined;
  };

  // The keychain token for the default GitHub remote as a non-secret `native`
  // account locator; the backend reads the token itself and hands it to gh.
  const githubTokenRef = (): GithubAccountRef | null => {
    const hosts = remoteHostsFor(ForgeKind.GitHub);
    if (!hosts) return null;
    // Same choice push makes: the token saved for the remote URL's username,
    // else the remote's saved choice, else the host's newest — so PRs and
    // pushes act as the same account.
    const tokens = get().providerTokens;
    const named = hosts.user ? tokens[providerTokenKey(hosts.credentialHost, hosts.user)] : undefined;
    const chosen = hosts.remote ? remoteTokenChoice(hosts.remote) : undefined;
    const token =
      named?.provider === "github" ? named : pickProviderTokenForHost(tokens, hosts.credentialHost, "github", chosen);
    return token
      ? { provider: "native", host: token.credentialHost, accountId: token.accountId, login: token.login }
      : null;
  };

  const pickPrToken = (
    hosts: NonNullable<ReturnType<typeof remoteHostsFor>>,
    provider: PrTokenProvider,
  ): StoredProviderToken | undefined =>
    selectPrProviderToken(
      get().providerTokens,
      hosts,
      provider,
      hosts.remote ? remoteTokenChoice(hosts.remote) : undefined,
    );

  const resolveTokenFor = (
    kind: ForgeKind,
    provider: "bitbucket" | "gitea" | "forgejo",
  ) => {
    const hosts = remoteHostsFor(kind);
    if (!hosts) return null;
    return pickPrToken(hosts, provider) ?? null;
  };

  const tokenAccountRefFor = (
    kind: ForgeKind,
    provider: "bitbucket" | "gitea" | "forgejo",
  ): GithubAccountRef | null => {
    const token = resolveTokenFor(kind, provider);
    return token
      ? {
          provider: "native",
          host: token.credentialHost,
          accountId: token.accountId,
          login: token.transportUsername ?? token.login,
        }
      : null;
  };

  const prAuthFor = (provider: string | null | undefined): PrAuthStatus => {
    switch (provider) {
      case ForgeKind.GitHub: {
        const ref = githubTokenRef();
        return { ready: ref !== null, label: ref ? `@${ref.login}` : null, awaitsForgeAuth: false };
      }
      case ForgeKind.GitLab: {
        const hosts = remoteHostsFor(ForgeKind.GitLab);
        if (!hosts) return { ready: false, label: null, awaitsForgeAuth: true };
        // glab cannot target plain HTTP or reverse-proxy subpaths — require REST
        // when the configured API root needs settings glab cannot represent.
        if (!hosts.requiresRestApi && get().gitlabGlabAuth(hosts.host, hosts.credentialHost, "gitlab")) {
          const glab = get().forgeAuth.find(
            (f) => f.provider === "gitlab" && f.cli === "glab" && f.authenticated === true,
          );
          const username = glab?.account?.username;
          return { ready: true, label: username ? `@${username}` : "glab", awaitsForgeAuth: true };
        }
        const token = pickPrToken(hosts, "gitlab");
        return { ready: Boolean(token), label: token ? `@${token.login}` : null, awaitsForgeAuth: true };
      }
      case ForgeKind.Bitbucket:
      case ForgeKind.Gitea:
      case ForgeKind.Forgejo: {
        const token = resolveTokenFor(provider, provider);
        return { ready: Boolean(token), label: token ? `@${token.login}` : null, awaitsForgeAuth: false };
      }
      case ForgeKind.CursorOrigin: {
        if (!remoteHostsFor(ForgeKind.CursorOrigin)) return { ready: false, label: null, awaitsForgeAuth: true };
        const origin = get().forgeAuth.find(
          (f) => f.provider === ForgeKind.CursorOrigin && f.authenticated === true,
        );
        if (!origin) return { ready: false, label: null, awaitsForgeAuth: true };
        const username = origin.account?.username;
        return { ready: true, label: username ? `@${username}` : "origin", awaitsForgeAuth: true };
      }
      default:
        return { ready: false, label: null, awaitsForgeAuth: false };
    }
  };

  return {
    remoteTokenChoice,
    prAuthFor,

    prAccountRef: () => {
      const { forge, summary } = storeLinks.openRepo();
      // A repository over SSH runs its PRs as the server's own gh/glab login
      // (remote/ssh-repos); this computer's accounts never apply there.
      if (summary && isRemoteLocator(summary.path)) return null;
      // GitHub — or an unknown forge still loading — uses the gh binding, which is
      // the historical behaviour (the store's PR gate treats unknown as capable).
      if (!forge) return get().repoAccountRef;
      if (forge.kind === ForgeKind.GitHub) return get().repoAccountRef ?? githubTokenRef();
      // Cursor Origin owns its CLI session; never pass a GitHub/GitLab account
      // through, or host-mismatch / gh fallback would fire.
      if (forge.kind === ForgeKind.CursorOrigin) return null;
      // Token-backed REST providers (Bitbucket, Gitea, Forgejo): pass the
      // token's non-secret keychain locator; the token itself never leaves Rust.
      if (forge.kind === ForgeKind.Bitbucket) return tokenAccountRefFor(ForgeKind.Bitbucket, "bitbucket");
      if (forge.kind === ForgeKind.Gitea) return tokenAccountRefFor(ForgeKind.Gitea, "gitea");
      if (forge.kind === ForgeKind.Forgejo) return tokenAccountRefFor(ForgeKind.Forgejo, "forgejo");
      // Only GitLab remains among native PR providers.
      const hosts = remoteHostsFor(ForgeKind.GitLab);
      if (!hosts) return null;
      // Prefer glab when it can represent the configured API root: a null ref
      // makes the backend use glab's zero-config transport. When a Web URL
      // override sets plain HTTP or a reverse-proxy subpath, bypass glab and
      // route through the REST client with a saved keychain token instead.
      if (!hosts.requiresRestApi && get().gitlabGlabAuth(hosts.host, hosts.credentialHost, "gitlab")) {
        return null;
      }
      // Otherwise a GitLane-owned keychain token (OAuth/PAT) authenticates the
      // backend's REST client. Pass the token's non-secret keychain locator — the
      // `native` provider tag routes to the GitLab provider (dispatch is by the
      // repo's forge, not this field); the token itself never leaves Rust.
      const token = pickPrToken(hosts, "gitlab");
      if (token) {
        return {
          provider: "native",
          host: token.credentialHost,
          accountId: token.accountId,
          login: token.login,
        };
      }
      return null;
    },

    transportAuthForRemote: (remote, direction = "push") => {
      const target = storeLinks.openRepo().remotes.find((r) => r.name === remote);
      if (!target) return null;
      // Git fetch/pull contact only remote.url. Push-family operations contact a
      // separate remote.pushurl when configured, falling back to remote.url.
      // Resolve the account from that exact URL so split-host remotes never send
      // one authority's helper/token to the other authority.
      const url = direction === "fetch" ? target.fetchUrl : target.pushUrl || target.fetchUrl;
      const info = detectRemoteUrl(url);
      if (!info.valid || info.ssh || !info.host || !info.credentialHost) return null;
      // Capture the narrowed authority so the glab closure below keeps the
      // non-null types (closures don't inherit the guard's narrowing).
      const host = info.host;
      const credentialHost = info.credentialHost;
      const effectiveProvider = remoteProviderFromOverride(target.forgeOverride) ?? info.provider;
      const provider = transportProviderForRemoteProvider(effectiveProvider);

      const glabAuth = get().gitlabGlabAuth(host, credentialHost, provider);

      // A GitLane-owned keychain token (OAuth or PAT, GL-132/GL-139) is fed to git
      // by the backend via GIT_ASKPASS and authenticates *by host*, so it activates
      // for a bare remote URL too — no username binding needed. `transportUsername`
      // is the sentinel for OAuth (oauth2 / x-token-auth), the handle for a PAT;
      // it matters to git only (Bitbucket PR REST calls always use Bearer).
      const tokenRef = (t: StoredProviderToken): GitTransportAuthRef => ({
        mode: "providerToken",
        provider: transportProviderForForgeAuth(t.provider),
        host,
        credentialHost,
        username: t.transportUsername ?? t.login,
        providerAccountId: t.accountId,
      });
      const tokenForHost = pickProviderTokenForHost(
        get().providerTokens,
        credentialHost,
        undefined,
        remoteTokenChoice(remote),
      );

      // `saveHttpsCredential` records the non-secret scope that was approved.
      // A non-Azure advanced path save needs the same one-invocation
      // `credential.useHttpPath=true` override as Azure, otherwise subsequent git
      // commands omit the path and cannot retrieve that helper entry. Match the
      // exact Git-decoded path, authority, and (when the URL pins one) username so
      // one path-scoped credential never changes lookup semantics for a different
      // account or repository on the same host.
      const markerProvider = forgeAuthProviderFor(effectiveProvider);
      const savedCredential = markerProvider ? readForgeCredentials()[markerProvider] : undefined;
      const usesSavedCredentialPath =
        savedCredential?.path != null &&
        savedCredential.path !== "" &&
        info.credentialPath === savedCredential.path &&
        savedCredential.credentialHost.trim().toLowerCase() === credentialHost.trim().toLowerCase() &&
        (!info.user || savedCredential.username.toLowerCase() === info.user.toLowerCase());
      const useHttpPath = effectiveProvider === "azure" || usesSavedCredentialPath;
      const helperAuth = (): GitTransportAuthRef => ({
        mode: "credentialHelper",
        host,
        credentialHost,
        username: info.user,
        ...(useHttpPath ? { useHttpPath: true } : {}),
      });

      // Origin HTTPS remotes stay on the system helper; never inject gh, glab,
      // or a GitLane-owned token (including a username that happens to match a
      // GitHub account).
      if (effectiveProvider === ForgeKind.CursorOrigin) {
        return info.user || useHttpPath ? helperAuth() : null;
      }

      // The HTTPS account mode selects the identity by the URL username; without
      // one, a keychain token or glab (both host-scoped) authenticate. A
      // path-scoped helper is also explicit auth: return its ref even for a bare
      // URL so Git receives the path and can let the helper supply the username.
      if (!info.user) {
        return tokenForHost ? tokenRef(tokenForHost) : (glabAuth ?? (useHttpPath ? helperAuth() : null));
      }

      const account = get().accounts.find(
        (a) => accountMatchesRemoteHost(a, info) && a.login.toLowerCase() === info.user!.toLowerCase(),
      );
      if (account) {
        return {
          mode: "githubGh",
          host,
          credentialHost,
          username: info.user,
          accountRef: account.ref,
        };
      }
      // An explicitly stored keychain token beats glab and the system helper —
      // prefer one keyed by the URL username, else any token for the host (an OAuth
      // token keyed by its sentinel username, not the human handle in the URL).
      const token = get().providerTokens[providerTokenKey(credentialHost, info.user)] ?? tokenForHost;
      if (token) return tokenRef(token);

      return glabAuth ?? helperAuth();
    },

    // GitLab: when glab is signed in, inject `glab auth git-credential` per
    // invocation — the same zero-config transport gh gives GitHub (GL-139). glab is
    // single-account and answers by host, so a URL username is optional. Gated on
    // glab CLI actually installed *and* authenticated (not a saved-credential
    // override), and skipped when an HTTPS credential is saved for GitLab — that
    // lives in the user's own helper, and glab's reset would shadow it.
    gitlabGlabAuth: (host, credentialHost, provider) => {
      if (provider !== "gitlab" || !glabUsableFor(get().forgeAuth)) return null;
      return { mode: "gitlabGlab", provider: "gitlab", host, credentialHost, username: null };
    },
  };
}
