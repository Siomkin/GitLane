// Pure clone-auth resolution: the single priority chain that decides how a
// clone authenticates — a selected gh account > an explicitly entered token >
// a GitLane keychain token > glab > a bare URL username > system credentials /
// SSH. Token/keychain inputs are currently hidden in the UI, but the resolver
// keeps the existing paths intact so old flows and stored metadata still work.
// Extracted from useCloneFlow's startClone so the clone form's "Will
// authenticate via …" status line and the actual clone can never disagree.
// No React, no IPC; unit-tested for parity in cloneAuth.test.ts.

import {
  ForgeKind,
  type TokenProvider,
  type GitTransportAuthRef,
  type GitTransportProvider,
  type GithubAccountRef,
  type GitlabGlabAuthRef,
} from "@/lib/api";
import { i18n } from "@/lib/i18n";
import {
  credentialScopePath,
  transportProviderForForgeAuth,
  transportProviderForRemoteProvider,
  type RemoteUrlInfo,
} from "@/lib/remotes/remotes";

/** The slice of a gh account the resolution needs (store/accounts `Account`). */
export interface CloneAuthAccount {
  login: string;
  ref: GithubAccountRef;
}

/** The slice of a stored keychain token the resolution needs. */
export interface CloneAuthToken {
  provider: GitTransportProvider;
  accountId: string;
  login: string;
  transportUsername?: string | null;
}

export interface CloneAuthInputs {
  remoteInfo: RemoteUrlInfo;
  /** The gh account picked in the form (already resolved from its id). */
  selectedAccount: CloneAuthAccount | null;
  /** Trimmed manual username ("" = none). */
  username: string;
  /** Manual token/password ("" = none). */
  password: string;
  /** GitLane-owned keychain token for the URL's credential host, if any. */
  tokenForHost: CloneAuthToken | undefined;
  /** glab-backed auth ref for a GitLab host, if glab is signed in. */
  glabRef: GitlabGlabAuthRef | null;
}

export type CloneAuthMethod =
  | "account" // a connected gh account
  | "enteredToken" // token typed into the form → saved to the git helper
  | "keychain" // GitLane-owned keychain token (OAuth/PAT)
  | "glab" // GitLab CLI credential
  | "system" // system git credential helpers (with or without a URL username)
  | "ssh"; // SSH key + agent

export interface CloneAuthPlan {
  auth: GitTransportAuthRef | null;
  method: CloneAuthMethod;
  /** The identity the status line names (@login / URL username), if any. */
  login: string | null;
}

/** Map a stored keychain-token record onto the clone-auth slice. Origin is a
 * forge-auth provider but not a git-transport provider, so its key is `"other"`. */
export function toCloneAuthToken(
  token:
    | {
        provider: TokenProvider;
        accountId: string;
        login: string;
        transportUsername?: string | null;
      }
    | undefined,
): CloneAuthToken | undefined {
  if (!token) return undefined;
  return {
    provider: transportProviderForForgeAuth(token.provider),
    accountId: token.accountId,
    login: token.login,
    transportUsername: token.transportUsername,
  };
}

/** The provider a clone URL maps to on a transport auth ref. */
export function cloneProviderFor(remoteInfo: RemoteUrlInfo): GitTransportProvider {
  return transportProviderForRemoteProvider(remoteInfo.provider);
}

/** Resolve how a clone of `remoteInfo` would authenticate. Priority order is
 * the contract: selected account > entered token > keychain token > glab >
 * bare username > system/SSH. */
export function planCloneAuth(inputs: CloneAuthInputs): CloneAuthPlan {
  const { remoteInfo, selectedAccount, username, password, tokenForHost, glabRef } = inputs;
  if (remoteInfo.valid && remoteInfo.ssh) return { auth: null, method: "ssh", login: null };

  const host = remoteInfo.host;
  const credentialHost = remoteInfo.credentialHost;
  const httpsClone = remoteInfo.valid && !remoteInfo.ssh && !!host && !!credentialHost;
  if (!httpsClone || !host || !credentialHost) return { auth: null, method: "system", login: null };

  const helperAuth = (helperUsername: string | null): GitTransportAuthRef => ({
    mode: "credentialHelper",
    host,
    credentialHost,
    username: helperUsername,
    ...(credentialScopePath(remoteInfo) !== null ? { useHttpPath: true } : {}),
  });
  if (remoteInfo.provider === ForgeKind.CursorOrigin) {
    if (password) {
      return {
        auth: helperAuth(username || null),
        method: "enteredToken",
        login: username || null,
      };
    }
    if (username) {
      return { auth: helperAuth(username), method: "system", login: username };
    }
    return { auth: null, method: "system", login: null };
  }
  if (selectedAccount) {
    return {
      auth: {
        mode: "githubGh",
        host,
        credentialHost,
        username: selectedAccount.login,
        accountRef: selectedAccount.ref,
      },
      method: "account",
      login: selectedAccount.login,
    };
  }
  if (password) {
    // An explicitly entered token wins — saved to the git helper, then used.
    return {
      auth: helperAuth(username || null),
      method: "enteredToken",
      login: username || null,
    };
  }
  if (tokenForHost) {
    return {
      auth: {
        mode: "providerToken",
        provider: tokenForHost.provider,
        host,
        credentialHost,
        username: tokenForHost.transportUsername ?? tokenForHost.login,
        providerAccountId: tokenForHost.accountId,
      },
      method: "keychain",
      login: tokenForHost.login,
    };
  }
  if (glabRef) {
    return { auth: glabRef, method: "glab", login: glabRef.username ?? null };
  }
  if (username) {
    return {
      auth: helperAuth(username),
      method: "system",
      login: username,
    };
  }
  return { auth: null, method: "system", login: null };
}

/** The clone form's one-line auth status for a resolved plan. */
export function cloneAuthStatusLine(plan: CloneAuthPlan): string {
  switch (plan.method) {
    case "ssh":
      return i18n.t("onboarding:cloneAuth.status.ssh");
    case "account":
      return i18n.t("onboarding:cloneAuth.status.account", { login: plan.login ?? "" });
    case "enteredToken":
      return i18n.t("onboarding:cloneAuth.status.enteredToken");
    case "keychain":
      return i18n.t("onboarding:cloneAuth.status.keychain", { login: plan.login ?? "" });
    case "glab":
      return i18n.t("onboarding:cloneAuth.status.glab");
    case "system":
      return plan.login
        ? i18n.t("onboarding:cloneAuth.status.systemWithUser", { login: plan.login })
        : i18n.t("onboarding:cloneAuth.status.systemDefault");
  }
}
