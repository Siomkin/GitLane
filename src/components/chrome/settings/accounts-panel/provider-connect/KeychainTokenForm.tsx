// Paste a token as GitLane's own transport token for GitHub, GitLab or
// Bitbucket: it is stored in the OS keychain and fed to git by GitLane's
// askpass bridge, which sets the user's credential helpers aside for that host
// — so a stale helper entry cannot get in the way. Saved, then checked against
// the open remotes. Where the keychain is unavailable, the same token can go to
// the Git credential helper instead.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { DEFAULT_CREDENTIAL_HOST, defaultTransportUsername, FORGE_NAMES, isForgeAuthProvider } from "@/lib/remotes/forgeHelp";
import type { ForgeKind, TokenProvider } from "@/lib/api";
import { useAccounts } from "@/store/accounts";
import { openProviderHost } from "@/store/accounts/credentialChecks";
import { inputCls } from "./ui";
import {
  CredentialSaveError,
  RemoteCheckResults,
  githubPasswordWarning,
  githubReadOnlyNote,
  secretPlaceholder,
  useCredentialSave,
} from "./credential-entry";

export function KeychainTokenForm({
  provider = "github",
  autoFocus = false,
  initialHost,
  initialUsername,
  onHostChange,
}: {
  provider?: TokenProvider;
  autoFocus?: boolean;
  initialHost?: string;
  initialUsername?: string;
  /** The typed host, so the surrounding guidance links that host's pages. */
  onHostChange?: (host: string) => void;
}) {
  const { t } = useTranslation("settings");
  const saveTransportToken = useAccounts((s) => s.saveTransportToken);
  const saveHttpsCredential = useAccounts((s) => s.saveHttpsCredential);
  const { outcome, busy, run, forgetThenRetry } = useCredentialSave();
  const github = provider === "github";
  const forge = FORGE_NAMES[provider as ForgeKind]?.label ?? provider;
  const defaultHost = DEFAULT_CREDENTIAL_HOST[provider] ?? "";
  // The open repo's matched remote for this provider supplies the default host
  // and URL username when opening Accounts directly. When an explicit
  // `initialHost` was handed in for another server (e.g. a secondary remote),
  // never borrow a username from a different server's remote.
  const [openHost] = useState(() => openProviderHost(provider));
  const [host, setHost] = useState(() => initialHost ?? openHost?.credentialHost ?? defaultHost);
  // Self-hosted-first forges (Gitea, Forgejo) and providers without a default
  // host show the host field up front so users see and confirm host:port.
  const [hostEditable, setHostEditable] = useState(
    () => host === "" || provider === "gitea" || provider === "forgejo",
  );
  const [username, setUsername] = useState(() => {
    if (initialUsername !== undefined) return initialUsername;
    const sameServerAsOpen =
      initialHost === undefined ||
      (openHost !== undefined &&
        initialHost.trim().toLowerCase() === openHost.credentialHost.trim().toLowerCase());
    return (sameServerAsOpen ? openHost?.user : null) ?? defaultTransportUsername(provider) ?? "";
  });
  const [token, setToken] = useState("");
  // The last save went to the helper after the keychain refused: a missing
  // helper then means neither storage is available.
  const [viaHelper, setViaHelper] = useState(false);
  const warning = githubPasswordWarning(host, token);
  const disabled = busy || host.trim() === "" || username.trim() === "" || token.trim() === "";

  const settle = (next: { ok: boolean }) => {
    if (next.ok) setToken("");
  };
  const saveWithHelper = () => {
    setViaHelper(true);
    const tracked = isForgeAuthProvider(provider) ? provider : undefined;
    void run(() => saveHttpsCredential(host.trim(), null, username.trim(), token, tracked)).then(settle);
  };
  const save = () => {
    setViaHelper(false);
    void run(() => saveTransportToken(provider, host, username, token)).then(settle);
  };

  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-2">
        {hostEditable && (
        <input
          value={host}
          onChange={(e) => {
            setHost(e.target.value);
            onHostChange?.(e.target.value);
          }}
          placeholder={
            github
              ? t("accounts.credentials.githubHostPlaceholder")
              : t("accounts.credentials.forgeHostPlaceholder", {
                  host: defaultHost || t("accounts.credentials.yourServer"),
                })
          }
          aria-label={t("accounts.credentials.forgeHostAria", { forge })}
          spellCheck={false}
          className={cn(inputCls, "sm:col-span-2")}
        />
        )}
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={t("accounts.credentials.forgeUsername", { forge })}
          aria-label={t("accounts.credentials.forgeUsername", { forge })}
          spellCheck={false}
          className={inputCls}
        />
        <input
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={github ? secretPlaceholder("github") : t("accounts.credentials.accessTokenLabel")}
          aria-label={github ? t("accounts.credentials.patAria") : t("accounts.credentials.accessTokenLabel")}
          type="password"
          spellCheck={false}
          autoFocus={autoFocus}
          className={inputCls}
        />
      </div>
      {!hostEditable && (
        <div className="mt-1.5 flex items-center gap-2 text-[11.5px] text-neutral-400 dark:text-neutral-500">
          <span>
            {t("accounts.credentials.onPrefix")}{" "}
            <span className="font-mono text-neutral-500 dark:text-neutral-400">{host}</span>
          </span>
          <button
            type="button"
            onClick={() => setHostEditable(true)}
            className={cn(
              "font-semibold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200",
              focusRing,
            )}
          >
            {t("accounts.credentials.edit")}
          </button>
        </div>
      )}
      {warning && <p className="mt-1.5 text-[12px] font-medium text-amber-600 dark:text-amber-400">{warning}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={save}
          className={cn(
            "h-9 rounded-lg bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white disabled:opacity-40",
            focusRing,
          )}
        >
          {busy ? t("accounts.credentials.saving") : t("accounts.credentials.saveToken")}
        </button>
      </div>
      {outcome?.ok === false && (
        <CredentialSaveError
          failure={outcome}
          busy={busy}
          keychainFailed={viaHelper}
          onUseHelper={saveWithHelper}
          onForgetShadowed={(name) => forgetThenRetry({ host: host.trim(), path: null }, name, saveWithHelper)}
        />
      )}
      {outcome?.ok === true && (
        <RemoteCheckResults
          checks={outcome.checks}
          note={outcome.note}
          readOnlyNote={github ? githubReadOnlyNote() : undefined}
        />
      )}
    </div>
  );
}
