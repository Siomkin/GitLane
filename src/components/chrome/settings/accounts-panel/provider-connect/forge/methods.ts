// A non-GitHub provider's Connect methods as data: the switch's options (its
// CLI first when it has one, then Access token and SSH key), which one opens
// first, and what each covers. Pure, so the rules are unit-tested.

import type { ForgeAuthStatus } from "@/lib/api";
import { DEFAULT_CREDENTIAL_HOST, supportsProviderTokenAuth } from "@/lib/remotes/forgeHelp";
import { i18n } from "@/lib/i18n";
import type { AccountsConnectPrefill } from "@/store/ui";
import { prSupportedFor } from "@/components/chrome/settings/accounts-panel/providers";
import {
  capabilityRows,
  type Capability,
  type TokenStorage,
} from "@/components/chrome/settings/accounts-panel/provider-connect/methods";

export type ForgeMethod = "cli" | "token" | "ssh";

/** Providers whose pull-request integration is driven by a GitLane keychain
 * token rather than an optional external CLI (e.g. `tea`). */
const TOKEN_PRIMARY_PROVIDERS = new Set(["gitea", "forgejo"]);

/** Resolve the initial authority and Web/API root for a provider connect form.
 * Explicit `prefill.webRoot` always wins; when a caller supplies only `host`
 * (e.g. PR auth recovery or "Update token"), recover the active repo's web root
 * if the authorities match so scheme and reverse-proxy subpaths stay intact. */
export function resolveForgePrefillTarget(
  provider: string,
  prefill: AccountsConnectPrefill | null | undefined,
  openHost: { credentialHost: string; webRoot: string | null } | undefined,
): { initialHost: string; initialWebRoot: string | null } {
  const initialHost =
    prefill?.host ?? openHost?.credentialHost ?? DEFAULT_CREDENTIAL_HOST[provider] ?? "";
  const prefillHost = prefill?.host?.trim().toLowerCase() ?? "";
  const openHostAuth = openHost?.credentialHost?.trim().toLowerCase() ?? "";
  const matchesOpenHost = Boolean(
    openHost?.webRoot && (!prefillHost || prefillHost === openHostAuth),
  );
  const initialWebRoot =
    prefill?.webRoot !== undefined
      ? prefill.webRoot
      : matchesOpenHost
        ? (openHost?.webRoot ?? null)
        : null;
  return { initialHost, initialWebRoot };
}

export function forgeMethods(status: ForgeAuthStatus): { value: ForgeMethod; label: string }[] {
  const token: { value: ForgeMethod; label: string } = {
    value: "token",
    label: i18n.t("settings:accounts.connect.methods.accessToken"),
  };
  const ssh: { value: ForgeMethod; label: string } = {
    value: "ssh",
    label: i18n.t("settings:accounts.connect.methods.sshKey"),
  };
  if (TOKEN_PRIMARY_PROVIDERS.has(status.provider)) {
    return status.cli ? [token, ssh, { value: "cli", label: status.authMethod }] : [token, ssh];
  }
  return status.cli ? [{ value: "cli", label: status.authMethod }, token, ssh] : [token, ssh];
}

/** Token-first for Gitea/Forgejo; otherwise the provider's CLI when it has one,
 * else Access token. */
export function initialForgeMethod(status: ForgeAuthStatus): ForgeMethod {
  if (TOKEN_PRIMARY_PROVIDERS.has(status.provider)) return "token";
  return status.cli ? "cli" : "token";
}

/** The pull-request tile: the same three cases the signed-in banner words,
 * plus a keychain token, which GitLane's GitLab and Bitbucket REST clients use. */
function prCapability(status: ForgeAuthStatus, method: ForgeMethod, storage: TokenStorage): Capability {
  const label = i18n.t("settings:accounts.connect.tiles.pullRequests");
  if (!prSupportedFor(status.provider)) {
    return { label, value: i18n.t("settings:accounts.connect.tiles.notInGitLaneYet"), tone: "muted" };
  }
  if (method === "cli") {
    return TOKEN_PRIMARY_PROVIDERS.has(status.provider)
      ? { label, value: i18n.t("settings:accounts.connect.tiles.needsApiCredential"), tone: "muted" }
      : { label, value: i18n.t("settings:accounts.connect.tiles.yes"), tone: "yes" };
  }
  if (method === "token" && storage === "keychain" && supportsProviderTokenAuth(status.provider)) {
    return {
      label,
      value: i18n.t(
        status.provider === "gitlab"
          ? "settings:accounts.connect.tiles.withApiScope"
          : "settings:accounts.connect.tiles.withPrAccess",
      ),
      tone: "yes",
    };
  }
  if (status.cli && !TOKEN_PRIMARY_PROVIDERS.has(status.provider)) {
    return {
      label,
      value: i18n.t("settings:accounts.connect.tiles.needsMethod", { method: status.authMethod }),
      tone: "muted",
    };
  }
  return { label, value: i18n.t("settings:accounts.connect.tiles.needsApiCredential"), tone: "muted" };
}

export function forgeCapabilities(
  status: ForgeAuthStatus,
  method: ForgeMethod,
  storage: TokenStorage = "helper",
): Capability[] {
  const prs = prCapability(status, method, storage);
  if (method === "cli") {
    // Only glab answers Git's credential prompts (transport_auth's GitlabGlab);
    // other CLIs (az, origin) sign in for pull requests, and fetch/push still
    // go through the user's helper or SSH.
    if (status.cli === "glab") {
      return capabilityRows(i18n.t("settings:accounts.connect.tiles.yes"), prs, status.cli);
    }
    const viaHelper: Capability = {
      label: "",
      value: i18n.t("settings:accounts.connect.tiles.viaHelperOrSsh"),
      tone: "muted",
    };
    return [
      { ...viaHelper, label: i18n.t("settings:accounts.connect.tiles.fetchPull") },
      { ...viaHelper, label: i18n.t("settings:accounts.connect.tiles.push") },
      prs,
      { label: i18n.t("settings:accounts.connect.tiles.storedBy"), value: status.cli ?? "", tone: "plain" },
    ];
  }
  if (method === "token") {
    return capabilityRows(
      i18n.t("settings:accounts.connect.tiles.withWriteAccess"),
      prs,
      i18n.t(
        storage === "keychain"
          ? "settings:accounts.connect.tiles.gitlaneKeychain"
          : "settings:accounts.connect.tiles.yourHelper",
      ),
    );
  }
  return capabilityRows(
    i18n.t("settings:accounts.connect.tiles.yes"),
    prs,
    i18n.t("settings:accounts.connect.tiles.yourKeySshAgent"),
  );
}
