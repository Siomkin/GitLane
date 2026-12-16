// The connect path for one provider the user picked. Each state is visually and
// verbally distinct so "not installed", "not signed in", "manual", and "signed
// in but no PR support" never read alike — and none looks like a broken account.
// Every provider shows one method at a time behind the same switch: GitHub's
// own configuration under `github/`, the others' (CLI first where one exists,
// then Access token and SSH key) under `forge/`.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import type { ForgeAuthStatus } from "@/lib/api";
import { providerInitials, type ProviderMeta } from "@/components/chrome/settings/accounts-panel/providers";
import type { AccountsConnectPrefill, AccountsConnectReason } from "@/store/ui";
import { GithubConnect } from "./github/GithubConnect";
import { ForgeConnect } from "./forge/ForgeConnect";
import { refreshBtnCls } from "./ui";

export function ProviderConnect({
  meta,
  status,
  accountLoading = false,
  reason = null,
  prefill = null,
  onBack,
  onRefresh,
}: {
  meta: ProviderMeta;
  /** The provider's auth probe — `null` for GitHub (handled by the gh path). */
  status: ForgeAuthStatus | null;
  /** The background whoami for this provider is in flight (identity resolving). */
  accountLoading?: boolean;
  /** Why it opened: a "Fix authentication…" toast, if any. */
  reason?: AccountsConnectReason | null;
  /** Host + username prefill when replacing an existing keychain token. */
  prefill?: AccountsConnectPrefill | null;
  /** Back to the provider picker. */
  onBack: () => void;
  onRefresh: () => void;
}) {
  const { t } = useTranslation(["settings", "common"]);
  const refresh = (
    <button type="button" onClick={onRefresh} className={cn(refreshBtnCls, focusRing)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
        <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
        <path d="M21 3v5h-5" />
        <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
        <path d="M3 21v-5h5" />
      </svg>
      {t("settings:accounts.refresh")}
    </button>
  );

  return (
    <div className="rounded-xl border border-black/[0.08] bg-black/[0.015] p-4 dark:border-white/[0.1] dark:bg-white/[0.02]">
      {/* header */}
      <div className="flex items-center gap-3">
        <button type="button"
          onClick={onBack}
          aria-label={t("common:actions.back")}
          className={cn(
            "grid h-7 w-7 shrink-0 place-items-center rounded-lg text-neutral-400 transition hover:bg-black/5 dark:hover:bg-white/10",
            focusRing,
          )}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
            <path d="m15 6-6 6 6 6" />
          </svg>
        </button>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-black/[0.06] text-[11px] font-bold text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-300">
          {providerInitials(meta.name)}
        </span>
        <div className="text-[14px] font-semibold text-neutral-900 dark:text-white">
          {t("settings:accounts.connect.title", { name: meta.name })}
        </div>
        {meta.prSupported ? (
          <span className="ml-auto inline-flex h-[18px] items-center rounded-full bg-emerald-500/12 px-2 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
            {t("settings:accounts.capabilities.fullSupport")}
          </span>
        ) : (
          <span className="ml-auto inline-flex h-[18px] items-center rounded-full bg-black/[0.05] px-2 text-[10px] font-semibold text-neutral-500 dark:bg-white/[0.07] dark:text-neutral-400">
            {t("settings:accounts.capabilities.signInOnly")}
          </span>
        )}
      </div>

      <div className="mt-3.5">
        {meta.key === "github" ? (
          <GithubConnect
            key={`${reason ?? ""}:${prefill?.host ?? ""}:${prefill?.username ?? ""}:${prefill?.webRoot ?? ""}:${prefill?.replaceToken ?? ""}`}
            refresh={refresh}
            reason={reason}
            prefill={prefill}
          />
        ) : status ? (
          <ForgeConnect
            key={`${status.provider}:${reason ?? ""}:${prefill?.host ?? ""}:${prefill?.username ?? ""}:${prefill?.webRoot ?? ""}:${prefill?.replaceToken ?? ""}`}
            status={status}
            accountLoading={accountLoading}
            refresh={refresh}
            reason={reason}
            prefill={prefill}
          />
        ) : (
          <p className="text-[12.5px] text-neutral-500 dark:text-neutral-400">
            {t("settings:accounts.connect.noStatus")}
          </p>
        )}
      </div>
    </div>
  );
}
