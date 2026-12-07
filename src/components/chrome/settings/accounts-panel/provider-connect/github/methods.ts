// The Connect GitHub methods as data: the switch's options, which one opens
// first, and what each one covers. Pure, so the choice rules are unit-tested
// apart from the panels.

import { i18n } from "@/lib/i18n";
import type { AccountsConnectReason } from "@/store/ui";
import {
  capabilityRows as caps,
  type Capability,
  type TokenStorage,
} from "@/components/chrome/settings/accounts-panel/provider-connect/methods";

export type GithubMethod = "cli" | "token" | "ssh";

export function githubMethods(): { value: GithubMethod; label: string }[] {
  return [
    { value: "cli", label: i18n.t("settings:accounts.connect.methods.githubCli") },
    { value: "token", label: i18n.t("settings:accounts.connect.methods.accessToken") },
    { value: "ssh", label: i18n.t("settings:accounts.connect.methods.sshKey") },
  ];
}

/** Opened from "Fix authentication…" (a missing, rejected or under-permissioned
 * credential), the token method leads; otherwise the recommended GitHub CLI. */
export function initialMethod(reason: AccountsConnectReason | null | undefined): GithubMethod {
  return reason === "authFailure" || reason === "permission" ? "token" : "cli";
}

function needsCli(): Capability {
  return {
    label: i18n.t("settings:accounts.connect.tiles.pullRequests"),
    value: i18n.t("settings:accounts.connect.tiles.needsGithubCli"),
    tone: "muted",
  };
}

/** The four capability tiles each method's panel shows; the token's "Stored
 * by" follows the storage the user picked. */
export function githubCapabilities(method: GithubMethod, storage: TokenStorage = "keychain"): Capability[] {
  const yes = i18n.t("settings:accounts.connect.tiles.yes");
  const prYes: Capability = {
    label: i18n.t("settings:accounts.connect.tiles.pullRequests"),
    value: yes,
    tone: "yes",
  };
  if (method === "cli") return caps(yes, prYes, "gh");
  if (method === "ssh") return caps(yes, needsCli(), i18n.t("settings:accounts.connect.tiles.yourKeySshAgent"));
  // A keychain token also serves PRs (gh runs with it); a helper-stored one is
  // out of GitLane's reach, so PRs there still need a gh sign-in.
  const writeAccess = i18n.t("settings:accounts.connect.tiles.withWriteAccess");
  return storage === "keychain"
    ? caps(writeAccess, prYes, i18n.t("settings:accounts.connect.tiles.gitlaneKeychain"))
    : caps(writeAccess, needsCli(), i18n.t("settings:accounts.connect.tiles.yourHelper"));
}
