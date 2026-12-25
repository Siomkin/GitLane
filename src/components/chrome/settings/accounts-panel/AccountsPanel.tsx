// Settings → Accounts. Your connected accounts, plus one "Add a provider" button
// that opens a provider picker → that provider's connect page. Accounts exist for
// **auth only** — pull requests and per-remote push/fetch credentials (picked in
// Repository settings → Remotes). Commit identity is the separate Identities tab;
// connecting an account never touches `user.name`/`user.email`.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useAccounts } from "@/store/accounts";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { buildProviderSections } from "./accountsPanelModel";
import { PROVIDERS, type ProviderKey } from "./providers";
import { ConnectedAccountCard } from "./ConnectedAccountCard";
import { ConnectedForgeCard } from "./ConnectedForgeCard";
import { KeychainAccountCard } from "./KeychainAccountCard";
import { ProviderSection } from "./ProviderSection";
import { ProviderPicker } from "./ProviderPicker";
import { ProviderConnect } from "./provider-connect";
import type { AccountsConnectPrefill, AccountsConnectReason } from "@/store/ui";
import { TransportCredentialCard } from "./TransportCredentialCard";

type View =
  | { k: "list" }
  | { k: "pick" }
  | {
      k: "connect";
      provider: ProviderKey;
      reason?: AccountsConnectReason | null;
      prefill?: AccountsConnectPrefill | null;
    };

export function AccountsPanel() {
  const { t } = useTranslation("settings");
  const accounts = useAccounts((s) => s.accounts);
  const accountsLoading = useAccounts((s) => s.accountsLoading);
  const accountsError = useAccounts((s) => s.accountsError);
  const forgeAuth = useAccounts((s) => s.forgeAuth);
  const forgeAccountsLoading = useAccounts((s) => s.forgeAccountsLoading);
  const providerTokens = useAccounts((s) => s.providerTokens);
  const remotes = useRepo((s) => s.remotes);
  const loadAccounts = useAccounts((s) => s.loadAccounts);
  const loadForgeAuth = useAccounts((s) => s.loadForgeAuth);
  const reconcileProviderTokens = useAccounts((s) => s.reconcileProviderTokens);
  const [view, setView] = useState<View>({ k: "list" });
  const connectIntent = useUi((s) => s.accountsConnectIntent);
  const connectReason = useUi((s) => s.accountsConnectReason);
  const connectPrefill = useUi((s) => s.accountsConnectPrefill);

  useEffect(() => {
    void loadForgeAuth();
    // Drop keychain-token cards whose secret vanished outside GitLane.
    void reconcileProviderTokens();
  }, [loadForgeAuth, reconcileProviderTokens]);

  // A queued "Fix authentication…" request lands straight on that provider's
  // connect view (the picker when the provider is unknown). Consumed once;
  // clearing is idempotent, so StrictMode's doubled effect is harmless.
  useEffect(() => {
    if (!connectIntent) return;
    setView(
      PROVIDERS.some((p) => p.key === connectIntent)
        ? { k: "connect", provider: connectIntent, reason: connectReason, prefill: connectPrefill }
        : { k: "pick" },
    );
    useUi.getState().clearAccountsConnectIntent();
  }, [connectIntent, connectReason, connectPrefill]);

  const refresh = () => {
    void loadAccounts();
    void loadForgeAuth(true);
    void reconcileProviderTokens();
  };

  const forgeAccountsLoadingSet = new Set(forgeAccountsLoading);

  const providerSections = buildProviderSections({
    accounts,
    forgeAuth,
    tokens: Object.values(providerTokens),
    remotes,
  });
  const hasConnections = providerSections.length > 0;

  return (
    <>
      {/* HEADER */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-bold tracking-tight text-neutral-900 dark:text-white">
            {t("accounts.title")}
          </h2>
          <p className="mt-1.5 max-w-[520px] text-[13px] leading-snug text-neutral-600 dark:text-neutral-300 text-pretty">
            {t("accounts.subtitleBefore")}{" "}
            <span className="font-semibold text-neutral-800 dark:text-neutral-100">
              {t("accounts.subtitleEmphasis")}
            </span>{" "}
            {t("accounts.subtitleAfter")}
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          className={cn(
            "h-9 shrink-0 rounded-lg border border-black/10 px-3 text-[12.5px] font-semibold text-neutral-600 transition hover:bg-black/[0.04] dark:border-white/[0.12] dark:text-neutral-300 dark:hover:bg-white/[0.06]",
            focusRing,
          )}
        >
          {accountsLoading ? t("accounts.refreshing") : t("accounts.refresh")}
        </button>
      </div>

      <div className="mt-6">
        {view.k === "pick" ? (
          <ProviderPicker
            onBack={() => setView({ k: "list" })}
            onPick={(provider) => setView({ k: "connect", provider })}
          />
        ) : view.k === "connect" ? (
          <ProviderConnect
            meta={PROVIDERS.find((p) => p.key === view.provider) ?? PROVIDERS[0]}
            status={
              view.provider === "github" ? null : forgeAuth.find((f) => f.provider === view.provider) ?? null
            }
            accountLoading={forgeAccountsLoadingSet.has(view.provider)}
            reason={view.reason}
            prefill={view.prefill}
            onBack={() =>
              setView(view.prefill && view.prefill.replaceToken !== false ? { k: "list" } : { k: "pick" })
            }
            onRefresh={refresh}
          />
        ) : (
          <>
            {/* Only a genuine failure lands here now. An unusable `gh` (missing,
                too old) is no longer an error at all — it just means no GitHub
                accounts, and the reason is raised on the GitHub connect flow,
                where the user actually asked for it. */}
            {accountsError && (
              <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-3 text-[12px] text-rose-500">
                {accountsError}
              </div>
            )}

            {hasConnections ? (
              <div className="flex flex-col gap-5">
                {providerSections.map((sec) => (
                  <ProviderSection key={sec.provider} provider={sec.provider} capability={sec.capability}>
                    {sec.ghAccounts.map((account) => (
                      <ConnectedAccountCard key={account.id} account={account} />
                    ))}
                    {sec.forges.map((status) => (
                      <ConnectedForgeCard
                        key={status.provider}
                        status={status}
                        loading={forgeAccountsLoadingSet.has(status.provider)}
                      />
                    ))}
                    {sec.tokens.map((t) => (
                      <KeychainAccountCard
                        key={`${t.credentialHost}:${t.transportUsername ?? t.login}`}
                        account={{
                          provider: t.provider,
                          credentialHost: t.credentialHost,
                          login: t.login,
                          transportUsername: t.transportUsername,
                        }}
                        onUpdateToken={() =>
                          setView({
                            k: "connect",
                            provider: t.provider,
                            reason: "authFailure",
                            prefill: {
                              host: t.credentialHost,
                              username: t.transportUsername ?? t.login,
                            },
                          })
                        }
                      />
                    ))}
                    {sec.helpers.map((credential) => (
                      <TransportCredentialCard
                        key={`${credential.provider}:${credential.credentialHost}:${credential.credentialPath ?? ""}:${credential.login}:${credential.remoteName}`}
                        account={credential}
                      />
                    ))}
                  </ProviderSection>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-neutral-500 dark:text-neutral-400">
                {t("accounts.empty")}
              </p>
            )}

            <button
              type="button"
              onClick={() => setView({ k: "pick" })}
              className={cn(
                "mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-black/10 px-3.5 text-[13px] font-semibold text-neutral-700 transition hover:bg-black/[0.04] dark:border-white/[0.14] dark:text-neutral-200 dark:hover:bg-white/[0.06]",
                focusRing,
              )}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t("accounts.addProvider")}
            </button>
          </>
        )}
      </div>
    </>
  );
}
