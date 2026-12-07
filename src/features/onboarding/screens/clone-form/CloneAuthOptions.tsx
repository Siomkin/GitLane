// The expanded auth section of the clone form: pick a connected gh account for
// GitHub, or set the HTTPS username that Git's configured credential helper/GCM
// should authenticate as. Token/keychain inputs are intentionally hidden while
// the auth surface is simplified to CLI/GCM/SSH.

import { useTranslation } from "react-i18next";
import type { OnboardingApi } from "@/features/onboarding/flows/useOnboarding";
import { Select } from "@/components/ui/Select";

export const CloneAuthOptions = ({ ob }: { ob: OnboardingApi }) => {
  const { t } = useTranslation("onboarding");
  const manual = !ob.cloneForm.accountId;
  return (
    <div className="mt-2.5 rounded-xl border border-black/[0.07] bg-black/[0.015] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.025]">
      {ob.cloneForm.accounts.length > 0 && (
        <Select
          wrapperClassName="mb-2"
          aria-label={t("cloneAuth.accountAriaLabel")}
          value={ob.cloneForm.accountId ?? ""}
          onChange={(e) => ob.cloneForm.setAccountId(e.target.value || null)}
          className="h-9 w-full rounded-lg border border-black/10 bg-white pl-2.5 text-[13px] font-medium text-neutral-700 dark:border-white/[0.14] dark:bg-neutral-800 dark:text-neutral-200"
        >
          <option value="">{t("cloneAuth.systemCredentialsOption")}</option>
          {ob.cloneForm.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {t("cloneAuth.accountOption", { login: a.login, forge: a.forge })}
            </option>
          ))}
        </Select>
      )}
      {manual && (
        <div>
          <input
            value={ob.cloneForm.username}
            onChange={(e) => ob.cloneForm.setUsername(e.target.value)}
            placeholder={t("cloneAuth.httpsUsernamePlaceholder")}
            spellCheck={false}
            className="h-9 rounded-lg border border-black/10 bg-white px-2.5 font-mono text-[13px] text-neutral-700 placeholder:font-sans placeholder:text-neutral-400 dark:border-white/[0.14] dark:bg-neutral-800 dark:text-neutral-200"
          />
        </div>
      )}
      <p className="mt-2 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
        {t("cloneAuth.helperHint")}
      </p>
    </div>
  );
};
