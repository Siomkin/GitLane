// Access token for a non-GitHub provider: its token page (GitLab's on the
// remote's own host) or its docs, suggested settings in generic words (no
// repository names), and GitLane's keychain form where GitLane can own the
// token (GitLab, Bitbucket) beside the credential-helper form.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openExternalUrl } from "@/lib/openExternal";
import type { ForgeAuthStatus } from "@/lib/api";
import type { AccountsConnectPrefill } from "@/store/ui";
import { supportsProviderTokenAuth, tokenHelp } from "@/lib/remotes/forgeHelp";
import { openProviderHost } from "@/store/accounts/credentialChecks";
import { KeychainTokenForm } from "@/components/chrome/settings/accounts-panel/provider-connect/KeychainTokenForm";
import { CredentialEntryForm } from "@/components/chrome/settings/accounts-panel/provider-connect/credential-entry";
import {
  AccessTokenMethod,
  linkButtonCls,
  mono,
  mutedTextCls,
  Setting,
} from "@/components/chrome/settings/accounts-panel/provider-connect/methods";
import { forgeCapabilities, resolveForgePrefillTarget } from "./methods";

function Needs({ status }: { status: ForgeAuthStatus }) {
  const { t } = useTranslation("settings");
  const suggestions = t("accounts.connect.tokenMethod.suggestions");
  if (status.provider === "gitlab") {
    return (
      <>
        <p className={mutedTextCls}>{suggestions}</p>
        <Setting name={mono("read_repository")}>{t("accounts.connect.tokenMethod.gitlabReadRepo")}</Setting>
        <Setting name={mono("write_repository")}>{t("accounts.connect.tokenMethod.gitlabWriteRepo")}</Setting>
        <Setting name={mono("api")}>{t("accounts.connect.tokenMethod.gitlabApi")}</Setting>
      </>
    );
  }
  if (status.provider === "bitbucket") {
    return (
      <>
        <p className={mutedTextCls}>
          {suggestions} {t("accounts.connect.tokenMethod.bitbucketIntro")}
        </p>
        <Setting name={t("accounts.connect.tokenMethod.bitbucketRepos")}>
          {t("accounts.connect.tokenMethod.bitbucketReposDesc")}
        </Setting>
        <Setting name={t("accounts.connect.tokenMethod.bitbucketPrs")}>
          {t("accounts.connect.tokenMethod.bitbucketPrsDesc")}
        </Setting>
        <Setting name={t("accounts.connect.tokenMethod.bitbucketUsername")}>
          {t("accounts.connect.tokenMethod.bitbucketUsernameBefore")}{" "}
          {mono("x-bitbucket-api-token-auth")}
          {t("accounts.connect.tokenMethod.bitbucketUsernameAfter")}
        </Setting>
      </>
    );
  }
  if (status.provider === "gitea" || status.provider === "forgejo") {
    return (
      <>
        <p className={mutedTextCls}>{suggestions}</p>
        <Setting name={mono("repository")}>{t("accounts.connect.tokenMethod.giteaRepoScope")}</Setting>
        <Setting name={mono("issue")}>{t("accounts.connect.tokenMethod.giteaIssueScope")}</Setting>
      </>
    );
  }
  return (
    <p className={mutedTextCls}>
      {suggestions} {t("accounts.connect.tokenMethod.genericNeeds", { forge: status.forge })}
    </p>
  );
}

export function TokenMethod({
  status,
  recommended,
  autoFocus = false,
  prefill = null,
}: {
  status: ForgeAuthStatus;
  recommended: boolean;
  autoFocus?: boolean;
  prefill?: AccountsConnectPrefill | null;
}) {
  const { t } = useTranslation("settings");
  const keychainSupported = supportsProviderTokenAuth(status.provider);
  const [openHost] = useState(() => openProviderHost(status.provider));
  const { initialHost, initialWebRoot } = resolveForgePrefillTarget(status.provider, prefill, openHost);
  const [host, setHost] = useState(() => initialHost);
  const helpTarget =
    initialWebRoot && host.trim().toLowerCase() === initialHost.trim().toLowerCase()
      ? initialWebRoot
      : host;
  const { createUrl } = tokenHelp(status.provider, helpTarget);

  return (
    <AccessTokenMethod
      forge={status.forge}
      keychainSupported={keychainSupported}
      capabilities={(storage) => forgeCapabilities(status, "token", storage)}
      badge={recommended ? { label: t("accounts.connect.recommended"), accent: true } : undefined}
      createLinks={
        <div className="flex flex-wrap gap-2">
          {createUrl ? (
            <button type="button" onClick={() => openExternalUrl(createUrl)} className={linkButtonCls}>
              {t("accounts.connect.tokenMethod.personalAccessTokensLink")}
            </button>
          ) : (
            <button type="button" onClick={() => openExternalUrl(status.docsUrl)} className={linkButtonCls}>
              {t("accounts.connect.tokenMethod.forgeTokenDocsLink", { forge: status.forge })}
            </button>
          )}
        </div>
      }
      needs={<Needs status={status} />}
      keychainForm={
        keychainSupported ? (
          <KeychainTokenForm
            provider={status.provider}
            autoFocus={autoFocus}
            initialHost={initialHost}
            initialUsername={prefill?.username}
            onHostChange={setHost}
          />
        ) : undefined
      }
      helperForm={<CredentialEntryForm provider={status.provider} usernameHint={status.account?.username} />}
      helperExtra={
        status.provider === "bitbucket" && (
          <p className="text-[11.5px] leading-relaxed text-neutral-400 dark:text-neutral-500">
            {t("accounts.connect.tokenMethod.bitbucketGcmBefore")}{" "}
            <code className="font-mono">https://username@bitbucket.org/workspace/repo.git</code>.
          </p>
        )
      }
    />
  );
}
