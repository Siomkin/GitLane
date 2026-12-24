// GitHub's Access token: its fine-grained and classic token pages, the
// suggested settings (the user decides; no repository or owner names are
// shown), and either GitLane's keychain form or the credential-helper form.
// The links follow the host being saved for, so an Enterprise Server gets its
// own pages.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openExternalUrl } from "@/lib/openExternal";
import { tokenHelp } from "@/lib/remotes/forgeHelp";
import { openGithubRemote } from "@/store/accounts/credentialChecks";
import { ExternalLinkIcon } from "@/components/ui/icons";
import type { AccountsConnectPrefill } from "@/store/ui";
import { KeychainTokenForm } from "@/components/chrome/settings/accounts-panel/provider-connect/KeychainTokenForm";
import { CredentialEntryForm } from "@/components/chrome/settings/accounts-panel/provider-connect/credential-entry";
import { linkCls } from "@/components/chrome/settings/accounts-panel/provider-connect/ui";
import {
  AccessTokenMethod,
  linkButtonCls,
  mono,
  mutedTextCls,
  sectionLabelCls,
  Setting,
} from "@/components/chrome/settings/accounts-panel/provider-connect/methods";
import { githubCapabilities } from "./methods";

const CREDENTIAL_DOCS_URL = "https://docs.github.com/get-started/git-basics/caching-your-github-credentials-in-git";
const cardCls = "flex flex-col gap-2 rounded-[10px] border border-black/[0.08] p-3 dark:border-white/[0.1]";

function Needs({ highlightContents }: { highlightContents: boolean }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <p className={mutedTextCls}>{t("accounts.connect.tokenMethod.githubSuggestions")}</p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className={cardCls}>
          <span className={sectionLabelCls}>{t("accounts.connect.tokenMethod.fineGrained")}</span>
          <Setting name={t("accounts.connect.tokenMethod.resourceOwner")}>
            {t("accounts.connect.tokenMethod.resourceOwnerDesc")}
          </Setting>
          <Setting name={t("accounts.connect.tokenMethod.repoAccess")}>
            {t("accounts.connect.tokenMethod.repoAccessDesc")}
          </Setting>
          <Setting name={t("accounts.connect.tokenMethod.permissionsContents")} highlight={highlightContents}>
            {t("accounts.connect.tokenMethod.permissionsContentsDesc")}
          </Setting>
        </div>
        <div className={cardCls}>
          <span className={sectionLabelCls}>{t("accounts.connect.tokenMethod.classic")}</span>
          <Setting name={t("accounts.connect.tokenMethod.scope")}>
            {mono("repo")} {t("accounts.connect.tokenMethod.scopeDescAfter")}
          </Setting>
          <Setting
            name={
              <>
                {t("accounts.connect.tokenMethod.addPrefix")} <span className="font-mono">workflow</span>
              </>
            }
          >
            {t("accounts.connect.tokenMethod.workflowDescBefore")} {mono(".github/workflows")}.
          </Setting>
          <Setting name={t("accounts.connect.tokenMethod.expiration")}>
            {t("accounts.connect.tokenMethod.expirationDesc")}
          </Setting>
        </div>
      </div>
    </>
  );
}

export function TokenMethod({
  highlightContents = false,
  autoFocus = false,
  prefill = null,
}: {
  /** Opened from a refused permission: Contents: Read and write is the fix. */
  highlightContents?: boolean;
  autoFocus?: boolean;
  prefill?: AccountsConnectPrefill | null;
}) {
  const { t } = useTranslation("settings");
  const [host, setHost] = useState(() => prefill?.host ?? openGithubRemote()?.credentialHost ?? "github.com");
  const { fineGrainedUrl, classicUrl } = tokenHelp("github", host);

  return (
    <AccessTokenMethod
      forge="GitHub"
      keychainSupported
      capabilities={(storage) => githubCapabilities("token", storage)}
      createLinks={
        <div className="flex flex-wrap gap-2">
          {fineGrainedUrl && (
            <button type="button" onClick={() => openExternalUrl(fineGrainedUrl)} className={linkButtonCls}>
              {t("accounts.connect.tokenMethod.fineGrainedButton")}
            </button>
          )}
          {classicUrl && (
            <button type="button" onClick={() => openExternalUrl(classicUrl)} className={linkButtonCls}>
              {t("accounts.connect.tokenMethod.classicButton")}
            </button>
          )}
        </div>
      }
      needs={<Needs highlightContents={highlightContents} />}
      keychainForm={
        <KeychainTokenForm
          autoFocus={autoFocus}
          initialHost={prefill?.host}
          initialUsername={prefill?.username}
          onHostChange={setHost}
        />
      }
      helperForm={<CredentialEntryForm provider="github" />}
      helperExtra={
        <button type="button" onClick={() => openExternalUrl(CREDENTIAL_DOCS_URL)} className={linkCls}>
          <ExternalLinkIcon className="h-3.5 w-3.5" />
          {t("accounts.connect.tokenMethod.githubCredDocs")}
        </button>
      }
    />
  );
}
