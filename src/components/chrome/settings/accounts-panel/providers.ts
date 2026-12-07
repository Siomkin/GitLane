// Pure provider catalog + connect-state derivation for the Accounts panel.
// The add-account model only ever surfaces a provider's connect path when the
// user picks it — so this maps a provider to "what's the next step" without the
// panel rendering a permanent card per provider. No React/IPC here.

import { ForgeKind, type ForgeAccount, type ForgeAuthProvider, type ForgeAuthStatus } from "@/lib/api";
import { supportsPullRequests } from "@/lib/forgeHelp";
import { i18n } from "@/lib/i18n";

export type ProviderKey = "github" | ForgeAuthProvider;

export interface ProviderMeta {
  key: ProviderKey;
  name: string;
  /** GitLane can run pull/merge-request workflows for this provider — GitHub PRs,
   * GitLab MRs (GL-140), Bitbucket PRs (GL-141), and Cursor Origin PRs (read-first). */
  prSupported: boolean;
}

/** Providers surfaced on the Accounts page and its picker today. Gitea/Forgejo
 * stay in the full catalog for labels and `prSupportedFor` lookups, but are not
 * shown until their auth story is more concrete. */
export const VISIBLE_PROVIDER_KEYS: ProviderKey[] = [
  "github",
  "gitlab",
  "bitbucket",
  ForgeKind.CursorOrigin,
  "azure-devops",
];

/** Every provider the picker offers, GitHub first. */
export const PROVIDERS: ProviderMeta[] = [
  { key: "github", name: "GitHub", prSupported: supportsPullRequests("github") },
  { key: "gitlab", name: "GitLab", prSupported: supportsPullRequests("gitlab") },
  { key: "bitbucket", name: "Bitbucket", prSupported: supportsPullRequests("bitbucket") },
  { key: ForgeKind.CursorOrigin, name: "Cursor Origin", prSupported: supportsPullRequests(ForgeKind.CursorOrigin) },
  { key: "azure-devops", name: "Azure DevOps", prSupported: supportsPullRequests("azure-devops") },
  { key: "gitea", name: "Gitea", prSupported: supportsPullRequests("gitea") },
  { key: "forgejo", name: "Forgejo", prSupported: supportsPullRequests("forgejo") },
];

export function providerLabel(provider: ProviderKey): string {
  return PROVIDERS.find((p) => p.key === provider)?.name ?? provider;
}

/** Whether GitLane runs pull/merge-request workflows for this provider (GitHub,
 * GitLab, Bitbucket and Cursor Origin today). Drives copy that must not claim PRs are unavailable
 * for a forge that actually supports them. Unknown keys default to unsupported. */
export function prSupportedFor(provider: ProviderKey): boolean {
  return PROVIDERS.find((p) => p.key === provider)?.prSupported ?? false;
}

/** Two-letter avatar initials for a provider name. */
export function providerInitials(name: string): string {
  return name.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase();
}

/** Short capability hint shown beside each provider in the picker. */
export function capabilityHint(meta: ProviderMeta): string {
  return i18n.t(
    meta.prSupported
      ? "settings:accounts.capabilities.fullSupport"
      : "settings:accounts.capabilities.signInOnly",
  );
}

/** One-line CLI status for a picker row: which CLI drives this provider and
 * whether it's installed / signed in. `null` while the probe hasn't landed. */
export function cliStatusLine(status: ForgeAuthStatus | undefined): string | null {
  if (!status) return null;
  if (status.cli === null) {
    return status.authenticated
      ? status.account
        ? i18n.t("settings:accounts.picker.credentialSavedFor", { handle: accountHandle(status.account) })
        : i18n.t("settings:accounts.picker.credentialSaved")
      : i18n.t("settings:accounts.picker.noCli");
  }
  if (!status.available) {
    return i18n.t("settings:accounts.picker.cliNotInstalled", { cli: status.cli });
  }
  return status.authenticated
    ? i18n.t("settings:accounts.picker.signedInViaCli", { cli: status.cli })
    : i18n.t("settings:accounts.picker.cliInstalledNotSignedIn", { cli: status.cli });
}

/** Display form for a forge account: `@handle` for handle-style identities,
 * the raw value for email/UPN-style ones (e.g. Azure's AAD account). */
export function accountHandle(account: ForgeAccount): string {
  return account.username.includes("@") ? account.username : `@${account.username}`;
}
