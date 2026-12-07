// In-place recovery for an auth-failed clone: instead of a dead-end error the
// user picks a matching connected account, confirms their HTTPS helper/GCM
// setup, or follows SSH key guidance — plus a switch to the alternative
// transport. Token/keychain entry is intentionally hidden while the auth surface
// is simplified to CLI/GCM/SSH.

import { useTranslation } from "react-i18next";
import { openExternalUrl } from "@/lib/openExternal";
import { useUi } from "@/store/ui";
import type { AuthRecovery } from "@/features/onboarding/authRecovery";
import type { OnboardingApi } from "@/features/onboarding/flows/useOnboarding";
import { Select } from "@/components/ui/Select";

const linkCls =
  "inline-flex items-center gap-1.5 text-[12px] font-semibold text-[color:var(--accent)] hover:underline";
const GCM_URL = "https://github.com/git-ecosystem/git-credential-manager#git-credential-manager";

export const AuthRecoveryPanel = ({ ob, recovery }: { ob: OnboardingApi; recovery: AuthRecovery }) => {
  const { t } = useTranslation("onboarding");
  return (
    <div className="mt-6 w-full rounded-2xl border border-black/[0.07] bg-black/[0.015] p-5 text-left dark:border-white/[0.08] dark:bg-white/[0.025]">
      {recovery.ssh ? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
              {t("authRecovery.sshHeading")}
            </div>
            {recovery.host && (
              <span className="font-mono text-[12px] text-neutral-400 dark:text-neutral-500">{recovery.host}</span>
            )}
          </div>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {t("authRecovery.sshDescription", { forge: recovery.forgeLabel })}
          </p>
          <div className="mt-2.5 flex flex-col gap-1.5">
            {recovery.sshHelp.addUrl && (
              <button type="button" onClick={() => openExternalUrl(recovery.sshHelp.addUrl!)} className={linkCls}>
                {t("authRecovery.addSshKeyOnForge", { forge: recovery.forgeLabel })}
              </button>
            )}
            {recovery.sshHelp.docsUrl && (
              <button type="button" onClick={() => openExternalUrl(recovery.sshHelp.docsUrl!)} className={linkCls}>
                {t("authRecovery.sshSetupGuide")}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500">
              {t("authRecovery.fixAuthHeading")}
            </div>
            {recovery.credentialHost && (
              <span className="font-mono text-[12px] text-neutral-400 dark:text-neutral-500">
                {recovery.credentialHost}
              </span>
            )}
          </div>
          {ob.cloneForm.accounts.length > 0 && (
            <Select
              wrapperClassName="mt-3"
              aria-label={t("cloneAuth.accountAriaLabel")}
              value={ob.cloneForm.accountId ?? ""}
              onChange={(e) => ob.cloneForm.setAccountId(e.target.value || null)}
              className="h-9 w-full rounded-lg border border-black/10 bg-white pl-2.5 text-[13px] font-medium text-neutral-700 dark:border-white/[0.14] dark:bg-neutral-800 dark:text-neutral-200"
            >
              <option value="">{t("authRecovery.useHelperOption")}</option>
              {ob.cloneForm.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {t("authRecovery.retryAsAccount", { login: a.login, forge: a.forge })}
                </option>
              ))}
            </Select>
          )}
          {!ob.cloneForm.accountId && (
            <>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                {t("authRecovery.httpsDescription")}
              </p>
              <div className="mt-2.5 flex flex-col gap-1.5">
                <button type="button" onClick={() => openExternalUrl(GCM_URL)} className={linkCls}>
                  {t("authRecovery.gcmLink")}
                </button>
                {recovery.providerKey && (
                  <button
                    type="button"
                    onClick={() => useUi.getState().openAccountsSettings(recovery.providerKey ?? undefined)}
                    className={linkCls}
                  >
                    {t("authRecovery.checkProviderCli")}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
      {/* Footer: the sideways moves — the alternative transport (full switched
          URL in the tooltip) and the Accounts escape hatch. */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-black/5 pt-3 dark:border-white/5">
        {!recovery.ssh && recovery.sshUrl ? (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] text-neutral-500 dark:text-neutral-400">
            <span>{t("authRecovery.preferSsh")}</span>
            <button
              type="button"
              title={recovery.sshUrl}
              onClick={() => ob.cloneRecovery.retryWithUrl(recovery.sshUrl!)}
              className={linkCls}
            >
              {t("authRecovery.retryOverSsh")}
            </button>
            {recovery.sshHelp.addUrl && (
              <button type="button" onClick={() => openExternalUrl(recovery.sshHelp.addUrl!)} className={linkCls}>
                {t("cloneAuth.addSshKey")}
              </button>
            )}
          </div>
        ) : recovery.ssh && recovery.httpsUrl ? (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] text-neutral-500 dark:text-neutral-400">
            <span>{t("authRecovery.noSshKey")}</span>
            <button
              type="button"
              title={recovery.httpsUrl}
              onClick={() => ob.cloneRecovery.retryWithUrl(recovery.httpsUrl!)}
              className={linkCls}
            >
              {t("authRecovery.switchToHttps")}
            </button>
            <span>{t("authRecovery.switchToHttpsHint")}</span>
          </div>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => useUi.getState().openAccountsSettings(recovery.providerKey ?? undefined)}
          className="text-[12px] font-semibold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
        >
          {t("authRecovery.moreSignInOptions")}
        </button>
      </div>
    </div>
  );
};
