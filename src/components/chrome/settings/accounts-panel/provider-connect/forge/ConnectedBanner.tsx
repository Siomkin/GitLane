// The "connected" line above a provider's method switch. A GitLane-owned
// keychain token is what powers pull/merge requests (the git-helper credential
// covers transport only) and isn't reflected in the backend `authenticated`
// probe, so it leads; otherwise a signed-in CLI. Nothing when neither.

import { useTranslation } from "react-i18next";
import type { ForgeAuthStatus } from "@/lib/api";
import { supportsPullRequestsViaForgeAuth } from "@/lib/remotes/forgeHelp";
import type { StoredProviderToken } from "@/store/accounts";
import { accountHandle, prSupportedFor } from "@/components/chrome/settings/accounts-panel/providers";

const boxCls = "rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2.5";
const headCls = "text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-400";
const bodyCls = "mt-0.5 text-[11.5px] leading-relaxed text-neutral-500 dark:text-neutral-400";

export function ConnectedBanner({
  status,
  keychainToken,
  resolving,
}: {
  status: ForgeAuthStatus;
  keychainToken: StoredProviderToken | null;
  /** The background whoami is in flight and no account has landed yet. */
  resolving: boolean;
}) {
  const { t } = useTranslation("settings");
  const cli = status.cli ?? "";
  if (keychainToken) {
    return (
      <div className={boxCls}>
        <div className={headCls}>
          {t("accounts.connect.banner.prsReady", {
            handle: accountHandle({ username: keychainToken.login }),
          })}
        </div>
        <p className={bodyCls}>
          {t("accounts.connect.banner.keychainBodyBefore", { forge: status.forge })}
          {keychainToken.credentialHost ? (
            <>
              {" "}
              {t("accounts.connect.banner.keychainBodyOn")}{" "}
              <span className="font-mono">{keychainToken.credentialHost}</span>
            </>
          ) : null}
          {t("accounts.connect.banner.keychainBodyAfter")}
        </p>
      </div>
    );
  }
  if (status.authenticated !== true) return null;
  return (
    <div className={boxCls}>
      <div className={headCls}>
        {status.account
          ? t("accounts.connect.banner.signedInAs", { handle: accountHandle(status.account) })
          : resolving
            ? t("accounts.connect.banner.signedInResolving")
            : t("accounts.connect.banner.signedInToCli", { cli })}
      </div>
      <p className={bodyCls}>
        {!prSupportedFor(status.provider) ? (
          <>{t("accounts.connect.banner.noPrsYet", { forge: status.forge })}</>
        ) : supportsPullRequestsViaForgeAuth(status.provider) && status.cli ? (
          <>
            {t("accounts.connect.banner.prsViaCliBefore", { forge: status.forge })}{" "}
            <code className="font-mono">{cli}</code>{" "}
            {t("accounts.connect.banner.prsViaCliAfter")}
          </>
        ) : (
          <>{t("accounts.connect.banner.prsNeedApi")}</>
        )}
      </p>
    </div>
  );
}
