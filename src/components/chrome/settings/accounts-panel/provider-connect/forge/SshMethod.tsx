// SSH key for a non-GitHub provider: Git authenticates with the user's key and
// ssh-agent, GitLane stores nothing. Links out to the provider's key pages.

import { useTranslation } from "react-i18next";
import { openExternalUrl } from "@/lib/openExternal";
import type { ForgeAuthStatus } from "@/lib/api";
import { sshKeyHelp } from "@/lib/remotes/forgeHelp";
import { openProviderHost } from "@/store/accounts/credentialChecks";
import type { AccountsConnectPrefill } from "@/store/ui";
import { ExternalLinkIcon } from "@/components/ui/icons";
import { linkCls } from "@/components/chrome/settings/accounts-panel/provider-connect/ui";
import { MethodPanel } from "@/components/chrome/settings/accounts-panel/provider-connect/methods";
import { forgeCapabilities, resolveForgePrefillTarget } from "./methods";

export function SshMethod({
  status,
  prefill = null,
}: {
  status: ForgeAuthStatus;
  prefill?: AccountsConnectPrefill | null;
}) {
  const { t } = useTranslation("settings");
  const openHost = openProviderHost(status.provider);
  const { initialHost, initialWebRoot } = resolveForgePrefillTarget(status.provider, prefill, openHost);
  const { addUrl, docsUrl } = sshKeyHelp(status.provider, initialWebRoot ?? initialHost);
  return (
    <MethodPanel
      capabilities={forgeCapabilities(status, "ssh")}
      title={t("accounts.connect.methods.sshKey")}
      intro={
        <>
          {t("accounts.connect.sshMethod.forgeIntroBefore", { forge: status.forge })}{" "}
          <span className="font-mono">ssh://</span>{" "}
          {t("accounts.connect.sshMethod.forgeIntroAfter")}
        </>
      }
    >
      {(addUrl || docsUrl) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {addUrl && (
            <button type="button" onClick={() => openExternalUrl(addUrl)} className={linkCls}>
              <ExternalLinkIcon className="h-3.5 w-3.5" />
              {t("accounts.connect.sshMethod.forgeAddKey", { forge: status.forge })}
            </button>
          )}
          {docsUrl && (
            <button type="button" onClick={() => openExternalUrl(docsUrl)} className={linkCls}>
              <ExternalLinkIcon className="h-3.5 w-3.5" />
              {t("accounts.connect.sshMethod.forgeSetupKeys")}
            </button>
          )}
        </div>
      )}
    </MethodPanel>
  );
}
