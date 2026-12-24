// Which accounts can authenticate one remote — the pure view-model behind the
// per-remote account picker (GL-129). Credential-host equality is the rule the
// backend enforces for helper injection, so the picker offers exactly the
// accounts whose host matches the remote's push host; everything else falls
// back to the system git credentials, which is also the only path for forges
// GitLane can't inject tokens for yet. The note is honest about a CLI sign-in the
// Accounts page detected (e.g. glab): being signed in there is auth *status*,
// not something git pushes can use yet — saying "sign-in isn't available"
// while the Accounts page shows @you signed in read as a contradiction.

import { ForgeKind, type ForgeAuthStatus } from "@/lib/api";
import { i18n } from "@/lib/i18n";
import { effectiveRemoteInfo } from "@/lib/remotes/remoteForge";
import { providerLabel, type RemoteProvider } from "@/lib/remotes/remotes";
import {
  accountMatchesRemoteHost,
  pickProviderTokenForHost,
  providerTokenKey,
  TOKEN_ACCOUNT_PREFIX,
  type StoredProviderToken,
} from "@/store/accounts";
import type { AccountsConnectPrefill } from "@/store/ui";

/** Option value for "no bound account" — the select needs a string. */
export const SYSTEM_ACCOUNT = "";

/** The slice of the store's `Account` the picker needs (structural — keeps
 * this module store-free and unit-testable). */
export interface PickerAccount {
  id: string;
  host: string;
  login: string;
  healthy: boolean;
}

export interface RemoteAccountPickerModel {
  host: string | null;
  credentialHost: string | null;
  provider: RemoteProvider;
  ssh: boolean;
  username: string | null;
  /** Accounts that can authenticate this remote (host match). */
  matching: PickerAccount[];
  /** Everything the remote can be set to; the picker needs at least two. */
  options: { value: string; label: string }[];
  /** The option transport will use for this remote. */
  selected: string;
  /** Shown instead of the picker when no account matches: why this remote
   * uses system git credentials, and what (if anything) would enable one. */
  note: string | null;
  /** Onboarding prefill derived from the exact same resolved target as
   * `provider` so split-provider remotes never mix fetch host with push forge. */
  connectPrefill?: AccountsConnectPrefill;
}

/** Whether glab authenticates a GitLab remote for us: the same gate `gitlabGlab`
 * transport uses, minus the saved-credential check (kept in the store). Drives
 * the "authenticates through glab" note. */
function glabManages(provider: RemoteProvider, status: ForgeAuthStatus | undefined): boolean {
  return (
    provider === "gitlab" &&
    status?.cli === "glab" &&
    status?.available === true &&
    status?.authenticated === true
  );
}

/** Map a remote's detected provider onto the forge-auth probe key. */
const FORGE_PROVIDER: Partial<Record<RemoteProvider, string>> = {
  gitlab: "gitlab",
  bitbucket: "bitbucket",
  gitea: "gitea",
  forgejo: "forgejo",
  azure: "azure-devops",
  [ForgeKind.CursorOrigin]: ForgeKind.CursorOrigin,
};

export function remoteAccountPickerModel(
  remote: {
    fetchUrl: string;
    pushUrl: string;
    forgeOverride?: string | null;
    webUrlOverride?: string | null;
  },
  accounts: PickerAccount[],
  forgeAuth: ForgeAuthStatus[] = [],
  tokens: Record<string, StoredProviderToken> = {},
  chosenTokenKey?: string,
): RemoteAccountPickerModel {
  const info = effectiveRemoteInfo({
    fetchUrl: remote.fetchUrl,
    pushUrl: remote.pushUrl,
    forgeOverride: remote.forgeOverride ?? null,
    webUrlOverride: remote.webUrlOverride ?? null,
  });
  const prefillHost = info.displayHost ?? info.credentialHost ?? info.host;
  const connectPrefill: AccountsConnectPrefill | undefined = prefillHost
    ? {
        host: prefillHost,
        ...(info.user ? { username: info.user } : {}),
        webRoot: info.webRoot,
        replaceToken: false,
      }
    : undefined;
  // SSH remotes carry no account username — the SSH key IS the account
  // (gitcredentials only governs http(s) contexts). Never offer a picker.
  if (info.ssh) {
    return {
      host: info.host,
      credentialHost: info.credentialHost,
      provider: info.provider,
      ssh: true,
      username: info.user,
      matching: [],
      options: [],
      selected: SYSTEM_ACCOUNT,
      note: i18n.t("settings:repoSettings.remotes.accountPicker.sshNote"),
      connectPrefill,
    };
  }
  const matching = info.host ? accounts.filter((a) => accountMatchesRemoteHost(a, info)) : [];
  const credentialHost = info.credentialHost?.trim().toLowerCase();
  const hostTokens = Object.entries(tokens).filter(
    ([, t]) => t.provider === "github" && t.credentialHost.trim().toLowerCase() === credentialHost,
  );
  const tokenValue = ([key]: [string, StoredProviderToken]) => `${TOKEN_ACCOUNT_PREFIX}${key}`;

  // The same order as `transportAuthForRemote`, so the picker shows what git will use.
  const selectedValue = (): string => {
    const user = info.user;
    const gh = user ? matching.find((a) => a.login.toLowerCase() === user.toLowerCase()) : undefined;
    if (gh) return gh.id;
    if (!info.credentialHost) return SYSTEM_ACCOUNT;
    const namedKey = user ? providerTokenKey(info.credentialHost, user) : null;
    const fallback = pickProviderTokenForHost(tokens, info.credentialHost, "github", chosenTokenKey);
    const entry = hostTokens.find(([key]) => key === namedKey) ?? hostTokens.find(([, t]) => t === fallback);
    return entry ? tokenValue(entry) : SYSTEM_ACCOUNT;
  };

  return {
    host: info.host,
    credentialHost: info.credentialHost,
    provider: info.provider,
    ssh: false,
    username: info.user,
    matching,
    options: [
      // With a token saved, a URL with no username uses the token, so "system"
      // would not be what git does.
      ...(hostTokens.length === 0
        ? [{ value: SYSTEM_ACCOUNT, label: i18n.t("settings:repoSettings.remotes.accountPicker.systemCredentials") }]
        : []),
      ...matching.map((a) => ({
        value: a.id,
        label: i18n.t(
          a.healthy
            ? "settings:repoSettings.remotes.accountPicker.ghCliOption"
            : "settings:repoSettings.remotes.accountPicker.ghCliNeedsReauthOption",
          { login: a.login },
        ),
      })),
      ...hostTokens.map((entry) => ({
        value: tokenValue(entry),
        label: i18n.t("settings:repoSettings.remotes.accountPicker.keychainTokenOption", { login: entry[1].login }),
      })),
    ],
    selected: selectedValue(),
    note: noAccountNote(info.provider, info.host, info.user, false, forgeAuth),
    connectPrefill,
  };
}

function noAccountNote(
  provider: RemoteProvider,
  host: string | null,
  username: string | null,
  ssh: boolean,
  forgeAuth: ForgeAuthStatus[],
): string {
  const credentials = i18n.t(
    ssh
      ? "settings:repoSettings.remotes.accountPicker.sshKeyCreds"
      : "settings:repoSettings.remotes.accountPicker.gcmCreds",
  );
  if (!ssh && username) {
    return i18n.t("settings:repoSettings.remotes.accountPicker.transportWithUsername", {
      username,
      credentials,
    });
  }
  if (!host) return i18n.t("settings:repoSettings.remotes.accountPicker.usesCredentials", { credentials });
  if (provider === "github") {
    return i18n.t("settings:repoSettings.remotes.accountPicker.githubNote", { credentials });
  }
  if (provider === "other") {
    return i18n.t("settings:repoSettings.remotes.accountPicker.otherNote", { credentials });
  }
  // Known non-GitHub forge: reflect the Accounts page's CLI probe so the two
  // surfaces never contradict each other.
  const status = forgeAuth.find((f) => f.provider === FORGE_PROVIDER[provider]);
  const login = status?.account?.username;
  if (status?.authenticated === true) {
    // GitLab: GitLane wires glab's credential helper per invocation, so a glab
    // sign-in authenticates git directly (GL-139). Other forges still fall back
    // to the system credential helper.
    if (glabManages(provider, status)) {
      return login
        ? i18n.t("settings:repoSettings.remotes.accountPicker.glabSignedInAs", { login })
        : i18n.t("settings:repoSettings.remotes.accountPicker.glabSignedIn");
    }
    const cli = status.cli ?? i18n.t("settings:repoSettings.remotes.accountPicker.itsCli");
    return login
      ? i18n.t("settings:repoSettings.remotes.accountPicker.cliSignedInAs", { login, cli, credentials })
      : i18n.t("settings:repoSettings.remotes.accountPicker.cliSignedIn", { cli, credentials });
  }
  return i18n.t("settings:repoSettings.remotes.accountPicker.providerTransportNote", {
    provider: providerLabel(provider),
    credentials,
  });
}
