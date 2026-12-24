// SSH key: Git authenticates with the user's key and ssh-agent, GitLane stores
// nothing. Two steps — add the key on GitHub, then point the remote at SSH in
// Repository settings › Remotes (GitLane does not rewrite the remote from here).

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openExternalUrl } from "@/lib/openExternal";
import { sshKeyHelp } from "@/lib/remotes/forgeHelp";
import { openGithubRemote } from "@/store/accounts/credentialChecks";
import { linkCls } from "@/components/chrome/settings/accounts-panel/provider-connect/ui";
import { MethodPanel, strongTextCls } from "@/components/chrome/settings/accounts-panel/provider-connect/methods";
import { githubCapabilities } from "./methods";

export function SshMethod() {
  const { t } = useTranslation("settings");
  const [remote] = useState(() => openGithubRemote());
  const host = remote?.host ?? "github.com";
  const { addUrl, docsUrl } = sshKeyHelp("github", host);
  // Placeholder, not the real path: the panel shows no repository names.
  const sshUrl = `git@${host}:owner/repo.git`;
  return (
    <MethodPanel
      capabilities={githubCapabilities("ssh")}
      title={t("accounts.connect.methods.sshKey")}
      intro={t("accounts.connect.sshMethod.githubIntro", { host })}
    >
      <ol className="flex list-decimal flex-col gap-1.5 pl-[18px] text-[12.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
        <li>
          <span className={strongTextCls}>{t("accounts.connect.sshMethod.githubStep1Title")}</span>{" "}
          {addUrl && (
            <button type="button" onClick={() => openExternalUrl(addUrl)} className={linkCls}>
              {t("accounts.connect.sshMethod.githubAddKey")}
            </button>
          )}
          {docsUrl && (
            <>
              {" · "}
              <button type="button" onClick={() => openExternalUrl(docsUrl)} className={linkCls}>
                {t("accounts.connect.sshMethod.githubMakeKey")}
              </button>
            </>
          )}
        </li>
        <li>
          <span className={strongTextCls}>
            {t("accounts.connect.sshMethod.githubStep2Before")}{" "}
            {remote ? (
              <span className="font-mono">{remote.name}</span>
            ) : (
              t("accounts.connect.sshMethod.githubStep2Default")
            )}{" "}
            {t("accounts.connect.sshMethod.githubStep2After")}
          </span>{" "}
          {t("accounts.connect.sshMethod.githubStep2BodyBefore")}{" "}
          <span className="font-mono">{sshUrl}</span>.
        </li>
      </ol>
    </MethodPanel>
  );
}
